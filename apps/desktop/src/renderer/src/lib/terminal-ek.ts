/** Terminal: ek komutlar (modül özetleri ve yazma komutları). terminal.ts yardımcıları verir; hepsi arayüzle aynı IPC kanallarını kullanır. */
import type { Firma, Personel } from "../../../shared/api";
import { BES_FIRMA_ESIK, firmaBesKapsamindaMi } from "@bordro/db/bordro-saf";
import { tl } from "@/lib/bicim";
import type { Cikti, KomutTanim, Ortam, Satir } from "./terminal";

type Arg = { poz: string[]; bayrak: Record<string, string | true> };
export interface Yard {
  donemAl: (a: Arg) => { yil: number; ay: number; etiket: string };
  firmaGerek: (o: Ortam) => Firma;
  personelBul: (o: Ortam, anahtar: string) => Promise<Personel>;
  tablo: (b: string[], s: string[][], en?: number) => Satir[];
  maske: (tc: string | null) => string;
}
type Kayit = Record<string, unknown>;

const ok = (m: string): Satir => ({ t: "ok", m });
const cikti = (m: string): Satir => ({ t: "cikti", m });
const uyari = (m: string): Satir => ({ t: "uyari", m });
const ipucu = (m: string): Satir => ({ t: "ipucu", m });
const hepsi = (s: Satir[]): Cikti => ({ satirlar: s });
const yazma = (metin: string, uyar: string, is: () => Promise<string>): Cikti => ({ satirlar: [uyari(uyar)], onay: { metin, calistir: async () => [ok(await is())] } });

/** Para alanı mı? (…Kurus / …_kurus) */
const parali = (k: string) => /kurus$/i.test(k);
function deger(k: string, v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number" && parali(k)) return tl(v / 100);
  if (typeof v === "object") return "";
  return String(v);
}
/** Nesnenin skaler alanlarını "anahtar: değer" satırları olarak yazar (iç içe nesneler önekle). */
function nesne(o: unknown, filtre?: RegExp, onek = ""): Satir[] {
  if (!o || typeof o !== "object") return [];
  const s: Satir[] = [];
  for (const [k, v] of Object.entries(o as Kayit)) {
    if (filtre && !filtre.test(k)) continue;
    if (Array.isArray(v)) continue;
    if (v && typeof v === "object") { s.push(...nesne(v, undefined, `${onek}${k}.`)); continue; }
    const d = deger(k, v);
    if (d !== "") s.push(cikti(`  ${(onek + k).padEnd(28)} ${d}`));
  }
  return s;
}
/** Kayıt listesini skaler sütunlarıyla tablo yapar (en çok `kol` sütun, `sat` satır). */
function liste(y: Yard, l: unknown[], kol = 6, sat = 40, tercih: string[] = []): Satir[] {
  const rows = l as Kayit[];
  if (!rows.length) return [ipucu("Kayıt yok.")];
  const ilk = rows[0]!;
  const skaler = Object.keys(ilk).filter((k) => ilk[k] === null || typeof ilk[k] !== "object").filter((k) => !/^(id|firma_id|olusturma|guncelleme|firmaId)$/.test(k));
  const sec = [...tercih.filter((k) => skaler.includes(k)), ...skaler.filter((k) => !tercih.includes(k))].slice(0, kol);
  return [...y.tablo(sec, rows.slice(0, sat).map((r) => sec.map((k) => deger(k, r[k])))), ipucu(`${rows.length} kayıt${rows.length > sat ? ` (ilk ${sat})` : ""}`)];
}

let komutBul: (ad: string) => KomutTanim | undefined = () => undefined;
export function komutBulBagla(f: (ad: string) => KomutTanim | undefined): void { komutBul = f; }

function raporTablo(y: Yard, r: unknown): Satir[] {
  const t = r as { baslik?: string; kolonlar?: Array<{ ad?: string; baslik?: string } | string>; satirlar?: unknown[] };
  const kol = (t.kolonlar ?? []).map((c) => (typeof c === "string" ? c : c.baslik ?? c.ad ?? ""));
  const sat = t.satirlar ?? [];
  const bas = t.baslik ? [ipucu(t.baslik)] : [];
  if (kol.length && sat.length && Array.isArray(sat[0])) return [...bas, ...y.tablo(kol, (sat as unknown[][]).slice(0, 40).map((s) => s.map((h) => (h === null || h === undefined ? "" : String(h)))), 28), ipucu(`${sat.length} satır`)];
  if (kol.length && sat.length) {
    const an = Object.keys(sat[0] as Kayit);
    return [...bas, ...y.tablo(kol, (sat as Kayit[]).slice(0, 40).map((s) => an.slice(0, kol.length).map((a) => String(s[a] ?? ""))), 28), ipucu(`${sat.length} satır`)];
  }
  return [...bas, ...liste(y, sat, 7, 40)];
}


/** Rapor çıktısı: ekrana tablo; --pdf / --excel varsa mevcut üretimle (Raporlar ekranıyla aynı) dosya üretir (kayıt penceresi açılır). */
async function raporYanit(y: Yard, a: Arg, o: Ortam, r: unknown): Promise<Cikti> {
  const f = y.firmaGerek(o);
  const s = raporTablo(y, r);
  const yol: string[] = [];
  if (a.bayrak["--pdf"]) { const d = await window.api["rapor:pdf"](f.id, r as never); if (d) yol.push(`PDF: ${d}`); }
  if (a.bayrak["--excel"]) { const d = await window.api["rapor:excel"](f.id, r as never); if (d) yol.push(`Excel: ${d}`); }
  return hepsi([...s, ...yol.map((m) => ok(`✓ ${m}`))]);
}

const BASIM: Array<{ ad: string; a: string }> = [{ ad: "--pdf", a: "PDF üret (kayıt penceresi açılır)" }, { ad: "--excel", a: "Excel üret (kayıt penceresi açılır)" }];
type Tanim = Omit<KomutTanim, "tur" | "onay"> & { tur?: KomutTanim["tur"]; onay?: boolean };

export function ekKomutlar(y: Yard): KomutTanim[] {
  const k = (t: Tanim): KomutTanim => ({ tur: "Okuma", onay: false, ...t });
  const F = (o: Ortam) => y.firmaGerek(o);
  const tumu: KomutTanim[] = [
    k({ ad: "sube listele", grup: "Firma ve şube", parametre: "", ornek: "sube listele", aciklama: "Seçili firmanın şubeleri (SGK işyeri)",
      async calistir(_a, o) { const l = await window.api["kayit:liste"]("sube", { firma_id: F(o).id }, ["kod"]); return hepsi(liste(y, l, 6, 50, ["kod", "ad", "sgk_sicil_no", "il", "isveren_istisna_orani"])); } }),
    k({ ad: "lokasyon listele", grup: "Firma ve şube", parametre: "", ornek: "lokasyon listele", aciklama: "Çalışma lokasyonları",
      async calistir(_a, o) { const l = await window.api["kayit:liste"]("lokasyon", { firma_id: F(o).id }, ["kod"]); return hepsi(liste(y, l, 7, 50, ["kod", "ad", "birim", "il", "durum"])); } }),
    k({ ad: "kisi goster", grup: "Personel", parametre: "<tc son 4|ad>", ornek: "kisi goster Personel", aciklama: "Kişi Kartı (TC ile tekil, firmalar arası)",
      async calistir(a) {
        const q = a.poz.join(" ").toLocaleLowerCase("tr");
        if (!q) throw new Error("Kullanım: kisi goster <ad|tc son 4>");
        const l = (await window.api["kisi:liste"]()).filter((x) => `${x.ad} ${x.soyad}`.toLocaleLowerCase("tr").includes(q) || x.tc_kimlik_no.endsWith(a.poz[0]!));
        return hepsi(l.length ? l.slice(0, 20).map((x) => cikti(`${x.ad} ${x.soyad}  ${y.maske(x.tc_kimlik_no)}  aktif kayıt: ${x.aktif_personel_sayisi}  firmalar: ${x.aktif_firmalar ?? "—"}  son bordro: ${x.son_bordro_donemi ?? "—"}`)) : [uyari("Kişi bulunamadı.")]);
      } }),
    k({ ad: "tanim odeme listele", grup: "Tanımlar", parametre: "", ornek: "tanim odeme listele", aciklama: "Ödeme (tahakkuk) tanımları: genel + firmaya özel",
      async calistir(_a, o) { const f = F(o); const l = (await window.api["kayit:liste"]("odeme_tanimi", {}, ["sira"])).filter((t) => t.firma_id === null || t.firma_id === f.id); return hepsi(liste(y, l, 8, 80, ["ad", "baslangic", "net_mi", "sgk_li", "gv_li", "damga_li", "tekrar", "odeme_sirasi"])); } }),
    k({ ad: "tanim kesinti listele", grup: "Tanımlar", parametre: "", ornek: "tanim kesinti listele", aciklama: "Kesinti tanımları",
      async calistir(_a, o) { const f = F(o); const l = (await window.api["kayit:liste"]("kesinti_tanimi", {}, ["sira"])).filter((t) => t.firma_id === null || t.firma_id === f.id); return hepsi(liste(y, l, 8, 80, ["ad", "baslangic", "sgk_matrahindan", "gv_matrahindan", "damga_matrahindan", "tekrar"])); } }),
    k({ ad: "parametre goster", grup: "Tanımlar", parametre: "", ornek: "parametre goster", aciklama: "Yasal parametreler (ucret parametre ile aynı)",
      async calistir(a, o) { const c = komutBul("ucret parametre"); return c ? c.calistir(a, o) : hepsi([]); } }),
    k({ ad: "parametre gecmis", grup: "Tanımlar", parametre: "", ornek: "parametre gecmis", aciklama: "Parametre setleri ve kıdem tavanı geçmişi",
      async calistir() { const p = await window.api["motor:parametreler"](); return hepsi([...p.setler.map((s) => cikti(`${s.baslangic}  asgari brüt ${tl(s.asgariBrut)}  tavan ${tl(s.sgkTavan)}`)), ipucu("Kıdem tavanı:"), ...p.kidemTavani.map(([d, t]) => cikti(`  ${d}  ${(t === null ? "Açıklanmadı" : tl(t))}`))]); } }),
    k({ ad: "icra listele", grup: "İcra ve nafaka", parametre: "", ornek: "icra listele", aciklama: "İcra/nafaka dosyaları",
      async calistir(_a, o) { const h = await window.api["hukuk:ozet"](F(o).id); return hepsi(liste(y, h.icralar, 8, 50)); } }),
    k({ ad: "icra goster", grup: "İcra ve nafaka", parametre: "<dosya no|ad>", ornek: "icra goster 2026/123", aciklama: "Bir icra dosyasının ayrıntısı",
      async calistir(a, o) {
        const q = a.poz.join(" ").toLocaleLowerCase("tr"); const h = await window.api["hukuk:ozet"](F(o).id);
        const l = (h.icralar as unknown as Kayit[]).filter((r) => JSON.stringify(r).toLocaleLowerCase("tr").includes(q));
        return hepsi(l.length ? l.slice(0, 3).flatMap((r) => [ipucu("—"), ...nesne(r)]) : [uyari("Dosya bulunamadı.")]);
      } }),
    k({ ad: "icra kapat", grup: "İcra ve nafaka", parametre: "<dosya id>", ornek: "icra kapat 12", aciklama: "Dosyayı kapatır (aktif=0, durum KAPANDI)", tur: "Yazma", onay: true,
      async calistir(a) {
        const id = Number(a.poz[0]); if (!id) throw new Error("Kullanım: icra kapat <dosya id>");
        return yazma(`icra kapat ${id}`, `İcra dosyası ${id} kapatılacak (yazma).`, async () => { await window.api["kayit:guncelle"]("icra_dosyasi", id, { aktif: 0, durum: "KAPANDI" }); return `✓ Dosya ${id} kapatıldı. Denetim izine yazıldı.`; });
      } }),
    k({ ad: "bes listele", grup: "BES", parametre: "", ornek: "bes listele", aciklama: "BES'e dahil personel (oran/tutar)",
      async calistir(_a, o) {
        const l = (await window.api["kayit:liste"]("personel", { firma_id: F(o).id }, ["soyad", "ad"])).filter((p) => p.bes_uygula && !p.isten_cikis);
        return hepsi([...y.tablo(["Sicil", "Ad Soyad", "Şekil", "Oran", "Tutar"], l.map((p) => [p.sicil_no ?? "", `${p.ad} ${p.soyad}`, p.bes_sekli ?? "", p.bes_orani ?? "", p.bes_tutar_kurus ? tl(p.bes_tutar_kurus / 100) : ""])), ipucu(`${l.length} kişi`)]);
      } }),
    k({ ad: "bes oran", grup: "BES", parametre: "", ornek: "bes oran", aciklama: "BES kesinti kuralı",
      async calistir() { return hepsi([cikti("BES kesintisi = SGK matrahı × oran, aşağı yuvarlanmış tam TL; oran en az %3 (TUTAR modunda max(tutar, %3))."), cikti(`İşveren eşiği (4632 s. K. ek m.2): tüm şubelerde ${BES_FIRMA_ESIK}+ sigortalı çalışan (SGK dışı YÖNETİM hariç).`), cikti("Zorunlu katılım: emekli değil ve 45 yaş altı."), ipucu("BES/icra/nafaka kesinti sırası AÇIK.")]); } }),
    k({ ad: "bes kontrol", grup: "BES", parametre: "", ornek: "bes kontrol", aciklama: "45 yaş altı, emekli olmayan ve BES'siz personeli listeler",
      async calistir(_a, o) {
        const f = F(o);
        const tum = await window.api["kayit:liste"]("personel", { firma_id: f.id }, ["soyad", "ad"]);
        const sigortali = new Set(tum.filter((p) => !p.isten_cikis && p.grup !== "YÖNETİM").map((p) => (p.kisi_id != null ? `k:${p.kisi_id}` : `p:${p.id}`))).size;
        const kapsam = f.otomatik_bes ?? "OTOMATIK";
        if (!firmaBesKapsamindaMi(kapsam, sigortali)) {
          return hepsi([ok(`✓ ${f.kod}: otomatik BES muaf (${kapsam === "HARIC" ? "Hariç" : `${sigortali}/${BES_FIRMA_ESIK} sigortalı çalışan · 4632 s. K. ek m.2`}).`)]);
        }
        const yil = new Date().getFullYear();
        const l = tum.filter((p) => !p.isten_cikis && !p.bes_uygula && p.grup !== "EMEKLİ" && p.dogum_tarihi && yil - Number(p.dogum_tarihi.slice(0, 4)) < 45);
        return hepsi([...y.tablo(["Sicil", "Ad Soyad", "Doğum"], l.map((p) => [p.sicil_no ?? "", `${p.ad} ${p.soyad}`, p.dogum_tarihi ?? ""])), l.length ? uyari(`! ${l.length} kişide BES görünmüyor (muafiyet olabilir)`) : ok("✓ Zorunlu BES eksiği yok")]);
      } }),
    k({ ad: "cikis hesapla", grup: "İşten çıkış", parametre: "<sicil> --tarih yyyy-aa-gg --kod 03", ornek: "cikis hesapla P-0001 --tarih 2026-12-31 --kod 03", aciklama: "Kıdem/ihbar/izin önizlemesi (kaydetmez)", tur: "Hesap",
      bayraklar: [{ ad: "--tarih", a: "Çıkış tarihi" }, { ad: "--kod", a: "SGK çıkış kodu", deger: ["03", "04", "08", "12"] }],
      async calistir(a, o) {
        const p = await y.personelBul(o, a.poz.join(" ")); const tarih = a.bayrak["--tarih"]; const kod = a.bayrak["--kod"];
        if (typeof tarih !== "string" || typeof kod !== "string") throw new Error("Kullanım: cikis hesapla <sicil> --tarih yyyy-aa-gg --kod 03");
        const r = await window.api["cikis:onizle"](p.id, { cikisTarihi: tarih, cikisKodu: kod });
        return hepsi([cikti(`${p.ad} ${p.soyad} · çıkış ${tarih} · kod ${kod}`), ...nesne(r), ok("✓ Önizleme. Hiçbir kayıt yazılmadı.")]);
      } }),
    ...(["kidem", "ihbar", "izin"] as const).map((t) => k({ ad: `cikis ${t}`, grup: "İşten çıkış", parametre: "<sicil>", ornek: `cikis ${t} P-0001`, aciklama: `Kayıtlı çıkış hesabından ${t === "izin" ? "kullanılmayan izin" : t === "kidem" ? "kıdem tazminatı" : "ihbar tazminatı"} kalemi`,
      async calistir(a, o) {
        const p = await y.personelBul(o, a.poz.join(" ")); const r = await window.api["cikis:getir"](p.id);
        return hepsi(r ? [cikti(`${p.ad} ${p.soyad}`), ...nesne(r, t === "izin" ? /izin/i : new RegExp(t, "i"))] : [uyari("Bu personel için kayıtlı çıkış yok. 'cikis hesapla' ile önizleyin.")]);
      } })),
    k({ ad: "cikis sil", grup: "İşten çıkış", parametre: "<sicil>", ornek: "cikis sil P-0001", aciklama: "Kayıtlı çıkışı siler (kilitli ayda reddedilir)", tur: "Yazma", onay: true,
      async calistir(a, o) {
        const p = await y.personelBul(o, a.poz.join(" "));
        return yazma(`cikis sil ${p.sicil_no ?? p.id}`, `${p.ad} ${p.soyad} çıkış kaydı silinecek (yazma).`, async () => { await window.api["cikis:sil"](p.id); return "✓ Çıkış kaydı silindi. Denetim izine yazıldı."; });
      } }),
    k({ ad: "multinet tarife", grup: "Yan haklar", parametre: "", ornek: "multinet tarife", aciklama: "Yemek kartı (Multinet) tarife satırları",
      async calistir() { return hepsi(liste(y, await window.api["yemek:tarife"](), 6, 40)); } }),
    k({ ad: "multinet yukle", grup: "Yan haklar", parametre: "[dönem]", ornek: "multinet yukle 2026-12", aciklama: "Dönem yükleme özeti", tur: "Hesap", donem: true,
      async calistir(a, o) {
        const d = y.donemAl(a); const r = await window.api["yemek:yukleme"](F(o).id, d.yil, d.ay);
        const rows = ((r as unknown as Kayit).satirlar as unknown[] | undefined) ?? [];
        return hepsi([cikti(`Multinet · ${d.etiket}`), ...nesne(r), ...(rows.length ? liste(y, rows, 7, 30) : [])]);
      } }),
    k({ ad: "multinet bakiye", grup: "Yan haklar", parametre: "[yıl]", ornek: "multinet bakiye 2026", aciklama: "Bakiye defteri (yıl)",
      async calistir(a, o) { return hepsi(liste(y, await window.api["yemek:defter"](F(o).id, Number(a.poz[0] ?? new Date().getFullYear())), 7, 40)); } }),
    k({ ad: "multinet rapor", grup: "Yan haklar", parametre: "[yıl]", ornek: "multinet rapor 2026", aciklama: "Yıl defter toplamları",
      async calistir(a, o) {
        const l = (await window.api["yemek:defter"](F(o).id, Number(a.poz[0] ?? new Date().getFullYear()))) as unknown as Kayit[];
        const top: Record<string, number> = {};
        l.forEach((r) => Object.entries(r).forEach(([kk, v]) => { if (typeof v === "number" && parali(kk)) top[kk] = (top[kk] ?? 0) + v; }));
        return hepsi([cikti(`${l.length} satır`), ...Object.entries(top).map(([kk, v]) => cikti(`  ${kk.padEnd(26)} ${tl(v / 100)}`))]);
      } }),
    k({ ad: "belge sablon listele", grup: "Belge", parametre: "", ornek: "belge sablon listele", aciklama: "Word şablonları",
      async calistir(_a, o) { return hepsi(liste(y, await window.api["sablon:liste"](F(o).id), 5, 40, ["ad", "tur", "dosya_adi", "aktif", "guncelleme"])); } }),
    k({ ad: "belge ozluk", grup: "Belge", parametre: "<sicil>", ornek: "belge ozluk P-0001", aciklama: "Personelin özlük dosyası",
      async calistir(a, o) { const p = await y.personelBul(o, a.poz.join(" ")); return hepsi(liste(y, await window.api["ozluk:liste"](p.id), 5, 40, ["ad", "tur", "tarih"])); } }),
    k({ ad: "mesai hesapla", grup: "Puantaj ve mesai", parametre: "[dönem]", ornek: "mesai hesapla 2026-11", aciklama: "Mesai Hesabı önerisi (bordroya yazmaz)", tur: "Hesap", donem: true,
      async calistir(a, o) {
        const d = y.donemAl(a); const m = await window.api["mesai:ay"](F(o).id, d.yil, d.ay);
        return hepsi([cikti(`Mesai · ${d.etiket} · ${m.bitti ? "ay bitti" : "ay bitmedi, hesap yok"} · bordro ${m.bordroKilitli ? "kilitli" : "açık"}`), ...liste(y, m.satirlar, 7, 40), ok("✓ Öneridir; bordroya yalnız 'mesai onayla' ile işlenir.")]);
      } }),
    k({ ad: "mesai onayla", grup: "Puantaj ve mesai", parametre: "[dönem]", ornek: "mesai onayla 2026-11", aciklama: "Önerilen mesaiyi bordroya işler (önce yedek, geri alınabilir)", tur: "Yazma", onay: true, donem: true,
      async calistir(a, o) {
        const d = y.donemAl(a); const f = F(o); const m = await window.api["mesai:ay"](f.id, d.yil, d.ay);
        const idler = (m.satirlar as unknown as Array<{ personelId?: number }>).map((s) => s.personelId).filter((x): x is number => typeof x === "number");
        if (!idler.length) throw new Error("Onaylanacak mesai satırı yok.");
        return yazma(`mesai onayla ${d.etiket}`, `${idler.length} kişinin ${d.etiket} mesaisi bordroya işlenecek (yazma).`, async () => { const r = await window.api["mesai:onayla"](f.id, d.yil, d.ay, idler); return `✓ Onaylandı: ${JSON.stringify(r)}`; });
      } }),
    k({ ad: "bordro odeme", grup: "Bordro", parametre: "[dönem]", ornek: "bordro odeme 2026-12", aciklama: "1./2. ödeme takibi özeti", tur: "Hesap", donem: true,
      async calistir(a, o) { const d = y.donemAl(a); const r = await window.api["odeme:ay"](F(o).id, d.yil, d.ay); return hepsi([cikti(`Ödeme takibi · ${d.etiket} · bordro ${r.bordroKilitli ? "kilitli" : "açık"}`), ...liste(y, r.satirlar, 8, 40)]); } }),
    k({ ad: "rapor maliyet", grup: "Rapor", parametre: "[dönem] [--grup SUBE]", ornek: "rapor maliyet 2026-12 --grup SUBE", aciklama: "Maliyet raporu (ay içi)", tur: "Hesap", donem: true,
      bayraklar: [...BASIM, { ad: "--grup", a: "Gruplama", deger: ["AY", "SUBE", "LOKASYON", "PERSONEL"] }],
      async calistir(a, o) {
        const d = y.donemAl(a); const g = ((a.bayrak["--grup"] as string | undefined) ?? "SUBE").toUpperCase() as "AY" | "SUBE" | "LOKASYON" | "PERSONEL";
        return raporYanit(y, a, o, await window.api["rapor:getir"](F(o).id, { tur: "maliyet", bas: d.etiket, son: d.etiket, grup: g }));
      } }),
    k({ bayraklar: BASIM, ad: "rapor banka", grup: "Rapor", parametre: "[dönem]", ornek: "rapor banka 2026-12", aciklama: "Banka ödeme listesi (IBAN kontrollü)", tur: "Hesap", donem: true,
      async calistir(a, o) { const d = y.donemAl(a); return raporYanit(y, a, o, await window.api["rapor:getir"](F(o).id, { tur: "banka", yil: d.yil, ay: d.ay })); } }),
    k({ bayraklar: BASIM, ad: "rapor liste", grup: "Rapor", parametre: "", ornek: "rapor liste", aciklama: "Personel listesi raporu",
      async calistir(a, o) { return raporYanit(y, a, o, await window.api["rapor:getir"](F(o).id, { tur: "personel", tarih: null })); } }),
    k({ bayraklar: BASIM, ad: "rapor calistir", grup: "Rapor", parametre: "<tür> [dönem]", ornek: "rapor calistir fis 2026-12", aciklama: "Tür: fis, tazminat, turnover, karsilik, demografi, tesvik, kalem, izin, avans, ucret, mesaiDevamsizlik", tur: "Hesap", donem: true,
      async calistir(a, o) {
        const d = y.donemAl(a); const t = a.poz.find((p) => !/^\d{4}-\d{1,2}$/.test(p));
        if (!t) throw new Error("Kullanım: rapor calistir <tür> [dönem]");
        const ay2 = String(d.ay).padStart(2, "0"); const t1 = `${d.yil}-${ay2}-01`; const t2 = `${d.yil}-${ay2}-28`;
        const istekler: Record<string, unknown> = {
          fis: { tur: "fis", yil: d.yil, ay: d.ay }, tazminat: { tur: "tazminat", yil: d.yil, ay: d.ay }, turnover: { tur: "turnover", bas: t1, son: t2, grup: "AY" }, karsilik: { tur: "karsilik", tarih: t2 }, demografi: { tur: "demografi", tarih: t2 },
          tesvik: { tur: "tesvik", bas: t1, son: t2, grup: "KANUN" }, kalem: { tur: "kalem", bas: t1, son: t2, altTur: "ODEME" }, izin: { tur: "izin", bas: t1, son: t2 }, avans: { tur: "avans", bas: t1, son: t2 },
          ucret: { tur: "ucret", bas: null, son: null }, mesaiDevamsizlik: { tur: "mesaiDevamsizlik", yil: d.yil, basAy: d.ay, sonAy: d.ay },
        };
        const istek = istekler[t]; if (!istek) throw new Error(`Bilinmeyen rapor türü: ${t}`);
        return raporYanit(y, a, o, await window.api["rapor:getir"](F(o).id, istek as never));
      } }),
    k({ ad: "beyanname aphb", grup: "Beyanname", parametre: "[dönem]", ornek: "beyanname aphb 2026-12", aciklama: "APHB özeti (rapor aphb ile aynı)", tur: "Hesap", donem: true,
      async calistir(a, o) { const c = komutBul("rapor aphb"); return c ? c.calistir(a, o) : hepsi([]); } }),
    k({ bayraklar: BASIM, ad: "muhasebe fis", grup: "Muhasebe", parametre: "[dönem]", ornek: "muhasebe fis 2026-12", aciklama: "Muhasebe fişi taslağı (hesap kodları AÇIK)", tur: "Hesap", donem: true,
      async calistir(a, o) { const d = y.donemAl(a); return raporYanit(y, a, o, await window.api["rapor:getir"](F(o).id, { tur: "fis", yil: d.yil, ay: d.ay })); } }),
    k({ ad: "muhasebe maliyet", grup: "Muhasebe", parametre: "[dönem]", ornek: "muhasebe maliyet 2026-12", aciklama: "Konsolide maliyet toplamı", tur: "Hesap", donem: true,
      async calistir(a, o) { const d = y.donemAl(a); const v = await window.api["muhasebe:konsolide"](F(o).id, d.yil, d.ay); return hepsi([cikti(`Konsolide maliyet · ${d.etiket}`), ...nesne(v.toplam), ...v.uyarilar.slice(0, 5).map((u) => uyari(`! ${u}`))]); } }),
    k({ ad: "muhasebe kapanis", grup: "Muhasebe", parametre: "[dönem]", ornek: "muhasebe kapanis 2026-12", aciklama: "Tahakkuk ve kesintiler (ay kapanış özeti)", tur: "Hesap", donem: true,
      async calistir(a, o) { const d = y.donemAl(a); const v = await window.api["muhasebe:tahakkuk"](F(o).id, d.yil, d.ay); return hepsi([cikti(`Tahakkuk toplamı · ${d.etiket}`), ...nesne(v.tahakkukToplam), cikti("Kesinti toplamı"), ...nesne(v.kesintiToplam)]); } }),
    k({ ad: "muhasebe reel", grup: "Muhasebe", parametre: "[dönem]", ornek: "muhasebe reel 2026-12", aciklama: "Mağaza reel maliyet özeti", tur: "Hesap", donem: true,
      async calistir(a, o) { const d = y.donemAl(a); const v = await window.api["muhasebe:reel"](F(o).id, d.yil, d.ay); return hepsi([cikti(`Reel maliyet · ${d.etiket}`), ...nesne(v.toplam), ...liste(y, v.satirlar, 7, 25)]); } }),
    k({ ad: "finans maas", grup: "Finans", parametre: "[dönem] [--odeme TUMU]", ornek: "finans maas 2026-12", aciklama: "Maaş listesi özeti (banka dosyası ekranda)", tur: "Hesap", donem: true,
      bayraklar: [{ ad: "--odeme", a: "Ödeme", deger: ["TUMU", "BIRINCI", "IKINCI"] }],
      async calistir(a, o) {
        const d = y.donemAl(a); const od = ((a.bayrak["--odeme"] as string | undefined) ?? "TUMU").toUpperCase() as "TUMU" | "BIRINCI" | "IKINCI";
        return hepsi([cikti(`Maaş listesi · ${d.etiket} · ${od}`), ...nesne(await window.api["finans:maasListesi"](F(o).id, d.yil, d.ay, od))]);
      } }),
    k({ ad: "finans plan", grup: "Finans", parametre: "[dönem]", ornek: "finans plan 2026-12", aciklama: "Ödeme planı özeti ve satırları", tur: "Hesap", donem: true,
      async calistir(a, o) {
        const d = y.donemAl(a); const v = await window.api["finans:ozet"]({ firmaId: F(o).id, donem: d.etiket });
        return hepsi([cikti(`Ödeme planı · ${d.etiket}`), ...nesne(v).filter((s) => !s.m.includes(".")), ...liste(y, v.satirlar, 7, 25), ...v.uyarilar.slice(0, 5).map((u) => uyari(`! ${u}`))]);
      } }),
    k({ ad: "hukuk icra", grup: "Hukuk", parametre: "", ornek: "hukuk icra", aciklama: "İcra/nafaka takibi",
      async calistir(_a, o) { return hepsi(liste(y, (await window.api["hukuk:ozet"](F(o).id)).icralar, 8, 50)); } }),
    k({ ad: "hukuk arabuluculuk", grup: "Hukuk", parametre: "", ornek: "hukuk arabuluculuk", aciklama: "Arabuluculuk dosyaları",
      async calistir(_a, o) { return hepsi(liste(y, (await window.api["hukuk:ozet"](F(o).id)).arabuluculuklar, 8, 50)); } }),
    k({ ad: "hukuk sureler", grup: "Hukuk", parametre: "", ornek: "hukuk sureler", aciklama: "Yaklaşan hukuki süreler",
      async calistir(_a, o) { return hepsi(liste(y, (await window.api["hukuk:ozet"](F(o).id)).sureler, 8, 50)); } }),
    k({ ad: "ayar goster", grup: "Ayarlar", parametre: "", ornek: "ayar goster", aciklama: "Uygulama ayarları (mod, kullanıcı, kopya klasörü)",
      async calistir() { return hepsi(nesne(await window.api["ayar:oku"]())); } }),
    k({ ad: "kopya yayinla", grup: "Ayarlar", parametre: "", ornek: "kopya yayinla", aciklama: "Görüntüleyici kopyasını şimdi yayınlar", tur: "Yazma", onay: true,
      async calistir() { return yazma("kopya yayinla", "Görüntüleyici kopyası yayınlanacak (yazma: ortak klasör).", async () => { await window.api["uygulama:kopyaAl"](); return "✓ Kopya yayınlandı."; }); } }),
    k({ ad: "yedek geri-yukle", grup: "Sistem", parametre: "<dosya>", ornek: "yedek geri-yukle bordro-2026-12-20.db", aciklama: "Seçilen yedeği geri yükler (mevcut veri değişir)", tur: "Yazma", onay: true,
      async calistir(a) {
        const d = a.poz.join(" "); if (!d) throw new Error("Kullanım: yedek geri-yukle <dosya> (yedek listele ile bakın)");
        return yazma(`yedek geri-yukle ${d}`, `DİKKAT: mevcut veri '${d}' yedeğiyle değişecek (geri alınamaz; önce 'yedek al' önerilir).`, async () => { await window.api["uygulama:geriYukle"](d); return "✓ Yedek geri yüklendi. Uygulamayı yeniden başlatın."; });
      } }),
    k({ ad: "izin ekle", grup: "İzin ve avans", parametre: "<sicil> --tur YILLIK --bas yyyy-aa-gg --bit yyyy-aa-gg", ornek: "izin ekle P-0001 --tur YILLIK --bas 2026-12-21 --bit 2026-12-25", aciklama: "İzin kaydı ekler (kilitli aya dokunursa reddedilir)", tur: "Yazma", onay: true,
      bayraklar: [{ ad: "--tur", a: "İzin türü", deger: ["YILLIK", "ALACAK", "MAZERET", "RAPOR", "ÜCRETSİZ", "DEVAMSIZLIK"] }, { ad: "--bas", a: "Başlangıç" }, { ad: "--bit", a: "Bitiş" }],
      async calistir(a, o) {
        const p = await y.personelBul(o, a.poz.join(" ")); const tur = String(a.bayrak["--tur"] ?? "").toLocaleUpperCase("tr"); const bas = a.bayrak["--bas"]; const bit = a.bayrak["--bit"];
        if (!tur || typeof bas !== "string" || typeof bit !== "string") throw new Error("Kullanım: izin ekle <sicil> --tur YILLIK --bas yyyy-aa-gg --bit yyyy-aa-gg");
        const gun = await window.api["izin:gunOner"](tur, bas, bit);
        return yazma(`izin ekle ${p.sicil_no ?? p.id}`, `${p.ad} ${p.soyad}: ${tur} ${bas} → ${bit} (${gun} gün) eklenecek (yazma).`, async () => { await window.api["kayit:ekle"]("izin", { personel_id: p.id, tur: tur as "YILLIK", baslangic: bas, bitis: bit, gun }); return "✓ İzin eklendi. Denetim izine yazıldı."; });
      } }),
    k({ ad: "izin sil", grup: "İzin ve avans", parametre: "<izin id>", ornek: "izin sil 15", aciklama: "İzin kaydını siler", tur: "Yazma", onay: true,
      async calistir(a) { const id = Number(a.poz[0]); if (!id) throw new Error("Kullanım: izin sil <izin id>"); return yazma(`izin sil ${id}`, `İzin kaydı ${id} silinecek (yazma).`, async () => { await window.api["kayit:sil"]("izin", id); return "✓ İzin silindi. Denetim izine yazıldı."; }); } }),
    k({ ad: "avans ekle", grup: "İzin ve avans", parametre: "<sicil> <tutar TL> --tarih yyyy-aa-gg --kesinti yyyy-aa", ornek: "avans ekle P-0001 5000 --tarih 2026-12-10 --kesinti 2026-12", aciklama: "Avans kaydı ekler (kesinti ayında AVANS KESİNTİSİ olur)", tur: "Yazma", onay: true,
      bayraklar: [{ ad: "--tarih", a: "Avans tarihi" }, { ad: "--kesinti", a: "Kesinti ayı (yyyy-aa)" }],
      async calistir(a, o) {
        const sicil = a.poz[0]; const tut = Number((a.poz[1] ?? "").replace(/\./g, "").replace(",", ".")); const tarih = a.bayrak["--tarih"]; const kes = a.bayrak["--kesinti"];
        if (!sicil || !(tut > 0) || typeof tarih !== "string" || typeof kes !== "string") throw new Error("Kullanım: avans ekle <sicil> <tutar> --tarih yyyy-aa-gg --kesinti yyyy-aa");
        const p = await y.personelBul(o, sicil);
        return yazma(`avans ekle ${sicil}`, `${p.ad} ${p.soyad}: ${tl(tut)} avans, ${kes} ayında kesilecek (yazma).`, async () => { await window.api["kayit:ekle"]("avans", { personel_id: p.id, tarih, tutar_kurus: Math.round(tut * 100), kesinti_donemi: kes }); return "✓ Avans eklendi. Denetim izine yazıldı."; });
      } }),
    k({ ad: "avans sil", grup: "İzin ve avans", parametre: "<avans id>", ornek: "avans sil 7", aciklama: "Avans kaydını siler", tur: "Yazma", onay: true,
      async calistir(a) { const id = Number(a.poz[0]); if (!id) throw new Error("Kullanım: avans sil <avans id>"); return yazma(`avans sil ${id}`, `Avans kaydı ${id} silinecek (yazma).`, async () => { await window.api["kayit:sil"]("avans", id); return "✓ Avans silindi. Denetim izine yazıldı."; }); } }),
  ];
  return tumu;
}

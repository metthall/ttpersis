/** İşten çıkış hesap dökümü HTML'i (A4 dikey): hizmet süresi, kıdem, ihbar, izin ücreti, çıkış ayı bordrosu, toplam. Masaüstü ve sunucu ortak. */
import { kacis, tarih, type Antet } from "./cikti-ortak.js";
import { CIKIS_KODLARI, type CikisHesabi } from "./tipler.js";

const bicim = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const para = (m: string | null | undefined) => (m == null ? "" : bicim.format(Number(m)));

export interface CikisBilgi {
  firma: { unvan: string; vergi_dairesi: string | null; vergi_no: string | null };
  personel: { ad: string; soyad: string; tc_kimlik_no: string | null; ise_giris: string; gorev: string | null; tahakkuk_sekli: string };
  sube: { kod: string; ad: string } | null;
}

export function cikisDokumuHtml(h: CikisHesabi, b: CikisBilgi, a: Antet): string {
  const g = h.girdi;
  const kod = CIKIS_KODLARI.find((k) => k.kod === g.cikisKodu);
  const satir = (a: string, d: string, sinif = "") => `<tr class="${sinif}"><td>${a}</td><td class="num">${d}</td></tr>`;
  const bolum = (baslik: string, icerik: string) => `<h2>${baslik}</h2><table>${icerik}</table>`;
  const sure = `${h.hizmet.yil} yıl ${h.hizmet.ay} ay ${h.hizmet.gun} gün`;
  const kidem = h.kidem
    ? bolum("Kıdem tazminatı",
      satir("Giydirilmiş aylık brüt ücret", para(String(g.giydirilmisBrutKurus! / 100)))
      + satir(`Kıdem tavanı (${tarih(g.cikisTarihi)} itibarıyla)`, para(h.kidem.tavan))
      + satir("Esas alınan ücret", para(h.kidem.esasUcret))
      + satir(`Hizmet süresi (${tarih(g.kidemBaslangic)} – ${tarih(g.cikisTarihi)})`, sure)
      + satir("Brüt kıdem tazminatı", para(h.kidem.brut))
      + satir("Damga vergisi", `− ${para(h.kidem.damga)}`)
      + satir("Net kıdem tazminatı", para(h.kidem.net), "toplam"))
    : `<h2>Kıdem tazminatı</h2><p class="kucuk">${g.kidemHak ? "Hizmet süresi 1 yıldan az; hak yok." : "Çıkış nedenine göre hak yok."}</p>`;
  const ihbar = h.ihbar
    ? bolum("İhbar tazminatı",
      satir("Giydirilmiş günlük brüt ücret", para(String(g.giydirilmisBrutKurus! / 100 / 30)))
      + satir("İhbar süresi", `${h.ihbar.gun} gün${h.ihbar.gun !== h.ihbar.yasalGun ? ` (yasal ${h.ihbar.yasalGun})` : ""}`)
      + satir(h.ihbar.vergi ? "Brüt ihbar tazminatı" : g.ihbarBordroyaYaz ? "Brüt ihbar tazminatı (çıkış ayı ücret bordrosunda; vergileri orada)" : "Brüt ihbar tazminatı (vergisi hesaplanamadı)", para(h.ihbar.brut), h.ihbar.vergi ? "" : "toplam")
      + (h.ihbar.vergi ? satir("Gelir vergisi", `− ${para(h.ihbar.vergi.gelirVergisi)}`) + satir("Damga vergisi", `− ${para(h.ihbar.vergi.damga)}`) + satir("Net ihbar tazminatı", para(h.ihbar.vergi.net), "toplam") : ""))
    : `<h2>İhbar tazminatı</h2><p class="kucuk">Çıkış nedenine göre hak yok.</p>`;
  const izin = h.izin
    ? bolum("Kullanılmayan yıllık izin ücreti",
      satir("Kullanılmayan izin", `${h.izin.gun.replace(".", ",")} gün`)
      + satir(`${h.izin.netMi ? "Net" : "Brüt"} izin ücreti (aylık ücret / 30 × gün; çıkış ayı ücret bordrosunda)`, para(h.izin.tutar), "toplam"))
    : "";
  const bordro = h.bordro
    ? bolum(`Çıkış ayı ücret bordrosu (${h.bordro.donem}${h.bordro.durum === "TASLAK" ? ", taslak" : ""})`,
      satir(g.ihbarBordroyaYaz && h.ihbar ? "Brüt toplam (ücret + ihbar + izin ücreti + diğer)" : "Brüt toplam (ücret + izin ücreti + diğer)", para(h.bordro.brutToplam))
      + satir("İşçi SGK + işsizlik", `− ${para(h.bordro.isciSgk)}`)
      + satir("Ödenecek gelir vergisi", `− ${para(h.bordro.gelirVergisi)}`)
      + satir("Damga vergisi", `− ${para(h.bordro.damga)}`)
      + satir("Bordro net ödenecek", para(h.bordro.netOdenecek), "toplam"))
    : `<h2>Çıkış ayı bordrosu</h2><p class="kucuk">Çıkış ayı bordrosu hesaplanamadı.</p>`;
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><style>
    * { box-sizing: border-box; }
    @page { size: A4; margin: 14mm 16mm; }
    body { font-family: "Segoe UI", Arial, sans-serif; color: #111; font-size: 9.5pt; margin: 0; }
    h1 { font-size: 14pt; margin: 0 0 2px; }
    h2 { font-size: 10.5pt; margin: 14px 0 4px; border-bottom: 1px solid #999; padding-bottom: 2px; }
    table { border-collapse: collapse; width: 100%; }
    td { padding: 2.5px 4px; border-bottom: 0.5px solid #ddd; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; width: 38%; }
    tr.toplam td { font-weight: 700; border-top: 1px solid #111; border-bottom: none; }
    .kucuk { font-size: 8pt; color: #444; }
    .ust { display: flex; justify-content: space-between; border-bottom: 1.5px solid #111; padding-bottom: 4px; }
    .kutu { margin-top: 18px; border: 1.5px solid #111; padding: 8px; display: flex; justify-content: space-between; font-size: 11pt; font-weight: 700; }
    .imza { display: flex; justify-content: space-between; margin-top: 40px; }
    .imza div { width: 42%; border-top: 1px solid #111; padding-top: 4px; text-align: center; font-size: 8.5pt; }
    .ust-sol { display: flex; align-items: center; }
    ${a.stil}
  </style></head><body>
  <div class="ust">
    <div class="ust-sol">${a.logoHtml}<div><h1>İşten Çıkış Hesap Dökümü</h1>
      <div class="kucuk">${kacis(b.firma.unvan)}${b.firma.vergi_dairesi || b.firma.vergi_no ? ` · ${kacis(b.firma.vergi_dairesi ?? "")} ${kacis(b.firma.vergi_no ?? "")}` : ""}${b.sube ? ` · Şube ${kacis(b.sube.kod)} ${kacis(b.sube.ad)}` : ""}</div></div></div>
    <div class="kucuk" style="text-align:right">Düzenleme: ${new Date().toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" })}</div>
  </div>
  ${bolum("Personel",
    satir("Ad soyad", kacis(`${b.personel.ad} ${b.personel.soyad}`))
    + (b.personel.tc_kimlik_no ? satir("T.C. kimlik no", kacis(b.personel.tc_kimlik_no)) : "")
    + (b.personel.gorev ? satir("Görevi", kacis(b.personel.gorev)) : "")
    + satir("İşe giriş", tarih(b.personel.ise_giris))
    + satir("Kıdem başlangıcı", tarih(g.kidemBaslangic))
    + satir("İşten çıkış", tarih(g.cikisTarihi))
    + satir("Çıkış nedeni (SGK kodu)", `${kacis(g.cikisKodu)} — ${kacis(kod?.ad ?? "")}`)
    + satir("Hizmet süresi", sure))}
  ${kidem}
  ${ihbar}
  ${izin}
  ${bordro}
  <div class="kutu"><span>Toplam ödenecek (${h.ihbar?.vergi ? "net kıdem + net ihbar" : "net kıdem"} + ücret bordrosu neti)</span><span>${para(h.toplamOdenecek)} TL</span></div>
  ${g.aciklama ? `<p class="kucuk">Açıklama: ${kacis(g.aciklama)}</p>` : ""}
  <p class="kucuk">Kıdem tazminatı gelir vergisinden istisnadır (GVK 25/7), SGK primine tabi değildir; yalnız damga vergisi kesilir.
    ${h.ihbar?.vergi ? "İhbar tazminatından gelir vergisi ve damga vergisi kesilir; SGK primi kesilmez. " : ""}${h.ihbar && !h.ihbar.vergi && !g.ihbarBordroyaYaz ? "İhbar tazminatının vergisi hesaplanamadığı için toplam ödenecek tutara dahil değildir. Bu döküm hesap bilgisidir, ödeme belgesi değildir." : "Yukarıdaki tutarları eksiksiz aldım."}</p>
  <div class="imza"><div>İşveren / yetkili<br>kaşe – imza</div><div>${kacis(`${b.personel.ad} ${b.personel.soyad}`)}<br>imza</div></div>
  </body></html>`;
}

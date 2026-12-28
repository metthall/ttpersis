/** Bordro dökümü (5 farklı tasarım: klasik yatay, özet dikey, detaylı yatay, kişi bazlı resmi dikey, dot-matrix ASCII), icmal ve ücret pusulası HTML şablonları. */
import { k, kacis, kalemler, kurusDegeri, tarih, tl, tlBos, type CiktiVerisi } from "./cikti-ortak.js";
import { pusulaBilgisi, type PusulaEksikGun, type PusulaKalemi } from "./pusula-saf.js";
import type { BordroCiktiTasarimi, BordroSatiri } from "./tipler.js";

const STIL = `
  * { box-sizing: border-box; }
  body { font-family: "Segoe UI", Arial, sans-serif; color: #111; margin: 0; }
  h1 { font-size: 13pt; margin: 0; }
  .ust { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 1.5px solid #111; padding-bottom: 4px; margin-bottom: 6px; }
  .ust .sag { text-align: right; font-size: 8pt; }
  .ust-sol { display: flex; align-items: center; }
  .kucuk { font-size: 7.5pt; color: #444; }
  table { border-collapse: collapse; width: 100%; }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .taslak { position: fixed; top: 40%; left: 0; right: 0; text-align: center; font-size: 90pt; color: rgba(200,0,0,.08);
    transform: rotate(-20deg); pointer-events: none; font-weight: 700; }
`;

const taslakDamgasi = (v: CiktiVerisi) => (v.donem.durum === "TASLAK" ? `<div class="taslak">TASLAK</div>` : "");

function basliklar(v: CiktiVerisi, baslik: string, ek = "") {
  const f = v.firma;
  return `<div class="ust">
    <div class="ust-sol">${v.antet.logoHtml}<div><h1>${kacis(baslik)}</h1><div class="kucuk">${kacis(f.unvan)}${f.vergi_dairesi || f.vergi_no ? ` · ${kacis(f.vergi_dairesi ?? "")} ${kacis(f.vergi_no ?? "")}` : ""}${ek}</div></div></div>
    <div class="sag"><b>Dönem: ${v.baslik}</b><br>${v.donem.durum === "KİLİTLİ" ? `Kilitli ${kacis(v.donem.kilitZamani?.slice(0, 16).replace("T", " "))}` : "TASLAK — kesinleşmemiş"}</div>
  </div>`;
}

function kisiYasalBilgi(v: CiktiVerisi, s: BordroSatiri) {
  const p = v.personeller.get(s.personelId);
  const kanun = s.kanunNo || p?.kanun_no || "";
  const grup = s.grup || p?.grup || "NORMAL";
  const derece = s.engelliDerece ?? (grup === "ENGELLİ" ? p?.engelli_derece ?? null : null);
  return { p, kanun, grup: derece ? `${grup} (${derece}. Der.)` : grup };
}

function subeGruplari(satirlar: BordroSatiri[]): Map<number, BordroSatiri[]> {
  const gruplar = new Map<number, BordroSatiri[]>();
  for (const s of satirlar) gruplar.set(s.subeId, [...(gruplar.get(s.subeId) ?? []), s]);
  return gruplar;
}

/* ---------------------------------------------------------------- 1. Klasik Yatay */

/** Sütunlar: [üst başlık, alt başlık, üst değer, alt değer]. Zirve tarzı iki satırlı hücreler A4 yataya sığar. */
const tutar = (...a: string[]) => (s: BordroSatiri) => k(s, ...a);
const SUTUNLAR: Array<[string, string, (s: BordroSatiri) => number, (s: BordroSatiri) => number]> = [
  ["Maaş brüt", "F.Mesai brüt", tutar("aylikBrut"), tutar("fazlaMesaiBrut")],
  ["Diğer ödeme", "Brüt toplam", tutar("sairOdemeBrut"), tutar("brutToplam")],
  ["SGK matrahı", "İşçi SGK", tutar("sgkMatrahi"), tutar("isciSgk")],
  ["İşsizlik (işçi)", "GV matrahı", tutar("isciIssizlik"), tutar("gvMatrahi")],
  ["Küm. GV matrahı", "Gelir vergisi", tutar("devirMatrahSonra"), tutar("gelirVergisi")],
  ["A.Ü. GV istisnası", "Ödenecek GV", tutar("asgariIstisna"), tutar("odenecekGv")],
  ["Damga", "Kesintiler", tutar("damga"), tutar("sairKesinti")],
  ["İşveren SGK", "İşv. işsizlik", tutar("isverenSgk"), tutar("isverenIssizlik")],
  ["İşv. istisnası", "Maliyet", tutar("isverenIstisna"), tutar("toplamMaliyet")],
];

function dokumSatiri(v: CiktiVerisi, s: BordroSatiri, no: number): string {
  const { p, kanun, grup } = kisiYasalBilgi(v, s);
  const alt = [p?.tc_kimlik_no ? kacis(p.tc_kimlik_no) : "", `sicil ${s.personelId}`, kanun ? kacis(kanun) : "", kacis(grup)].filter(Boolean).join(" · ");
  return `<tr>
    <td class="num">${no}</td>
    <td><b>${kacis(s.ad)} ${kacis(s.soyad)}</b><br><span class="kucuk">${alt}</span></td>
    <td class="num">${s.puantaj.primGunu}<br><span class="kucuk">${tarih(s.iseGiris)}</span></td>
    <td class="num">${tl(s.ucretKurus)}<br><span class="kucuk">${s.tahakkukSekli === "BRÜT" ? "Brüt" : "Net"} ${s.ucretSekli === "GÜNLÜK" ? "günlük" : ""}</span></td>
    ${SUTUNLAR.map(([, , a, b]) => `<td class="num">${tlBos(a(s))}<br>${tlBos(b(s))}</td>`).join("")}
    <td class="num net">${tl(k(s, "netOdenecek"))}</td>
    <td class="imza"></td>
  </tr>`;
}

function toplamSatiri(baslik: string, satirlar: BordroSatiri[]): string {
  const t = (f: (s: BordroSatiri) => number) => satirlar.reduce((x, s) => x + f(s), 0);
  return `<tr class="toplam">
    <td></td><td><b>${kacis(baslik)}</b><br><span class="kucuk">${satirlar.length} kişi</span></td>
    <td class="num">${t((s) => s.puantaj.primGunu)}</td><td></td>
    ${SUTUNLAR.map(([, , a, b]) => `<td class="num">${tl(t(a))}<br>${tl(t(b))}</td>`).join("")}
    <td class="num net">${tl(t(tutar("netOdenecek")))}</td><td></td>
  </tr>`;
}

export function bordroDokumuHtml(v: CiktiVerisi): string {
  const gruplar = subeGruplari(v.donem.satirlar);
  const baslik = `<thead><tr>
    <th>No</th><th>Ad soyad<br>TC · Sicil · Kanun · Grup</th><th>Gün<br>Giriş</th><th>Ücret</th>
    ${SUTUNLAR.map(([u, a]) => `<th>${u}<br>${a}</th>`).join("")}
    <th>Net<br>ödenecek</th><th class="imza">İmza</th>
  </tr></thead>`;

  let no = 0;
  const bolumler = [...gruplar].map(([subeId, satirlar]) => {
    const sb = v.subeler.get(subeId);
    return `<section class="sube">
      ${basliklar(v, "ÜCRET BORDROSU", ` · Şube: ${kacis(sb ? `${sb.kod} ${sb.ad}` : "")}${sb?.sgk_sicil_no ? ` · SGK işyeri: ${kacis(sb.sgk_sicil_no)}` : ""}`)}
      <table class="dokum">${baslik}<tbody>
        ${satirlar.map((s) => dokumSatiri(v, s, ++no)).join("")}
        ${toplamSatiri("Şube toplamı", satirlar)}
      </tbody></table>
    </section>`;
  }).join("");

  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><style>${STIL}
    @page { size: A4 landscape; margin: 10mm 8mm 12mm; }
    table.dokum { font-size: 7pt; }
    table.dokum th { font-weight: 600; text-align: right; border-bottom: 1px solid #111; padding: 2px 3px; vertical-align: bottom; }
    table.dokum th:nth-child(2) { text-align: left; }
    table.dokum td { padding: 2px 3px; border-bottom: .5px solid #bbb; vertical-align: top; line-height: 1.35; }
    table.dokum thead { display: table-header-group; }
    table.dokum tr { page-break-inside: avoid; }
    td.net { font-weight: 700; }
    .imza { width: 22mm; }
    tr.toplam td { border-top: 1px solid #111; border-bottom: 1.5px solid #111; font-weight: 600; background: #f3f3f3; }
    section.sube + section.sube { page-break-before: always; }
    section.icmal { page-break-before: always; }
    .icmal-izgara { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8mm; margin-top: 4mm; }
    .icmal table { font-size: 9pt; } .icmal td { padding: 3px 4px; border-bottom: .5px solid #ccc; }
    .icmal h2 { font-size: 10pt; margin: 0 0 2mm; border-bottom: 1px solid #111; }
    .icmal tr.vurgu td { font-weight: 700; border-top: 1px solid #111; }
    ${v.antet.stil}
  </style></head><body>${taslakDamgasi(v)}${bolumler}${icmalHtml(v)}</body></html>`;
}

/* ---------------------------------------------------------------- İcmal */

function icmalHtml(v: CiktiVerisi, kompakt = false): string {
  const s = v.donem.satirlar;
  const t = (...a: string[]) => s.reduce((x, r) => x + k(r, ...a), 0);
  const tablo = (baslik: string, satirlar: Array<[string, number, boolean?]>) => `<div><h2>${baslik}</h2><table>
    ${satirlar.map(([ad, d, vurgu]) => `<tr class="${vurgu ? "vurgu" : ""}"><td>${ad}</td><td class="num">${tl(d)}</td></tr>`).join("")}</table></div>`;
  const subeSatirlari = [...new Set(s.map((r) => r.subeId))].map((id) => {
    const rs = s.filter((r) => r.subeId === id);
    const sb = v.subeler.get(id);
    const tt = (...a: string[]) => rs.reduce((x, r) => x + k(r, ...a), 0);
    return `<tr><td>${kacis(sb ? `${sb.kod} ${sb.ad}` : "")}</td><td>${kacis(sb?.sgk_sicil_no ?? "")}</td><td class="num">${rs.length}</td>
      <td class="num">${rs.reduce((x, r) => x + r.puantaj.primGunu, 0)}</td><td class="num">${tl(tt("sgkMatrahi"))}</td>
      <td class="num">${tl(tt("netOdenecekSgkPrimi"))}</td><td class="num">${tl(tt("odenecekGv"))}</td><td class="num">${tl(tt("damga"))}</td></tr>`;
  }).join("");
  return `<section class="icmal${kompakt ? " icmal-kompakt" : ""}">
    ${kompakt ? "" : basliklar(v, "BORDRO İCMALİ")}
    <div class="icmal-izgara">
      ${tablo("SGK", [
        ["SGK matrahı", t("sgkMatrahi")], ["İşçi SGK primi", t("isciSgk")], ["İşveren SGK primi", t("isverenSgk")],
        ["İşçi işsizlik", t("isciIssizlik")], ["İşveren işsizlik", t("isverenIssizlik")], ["Toplam prim", t("toplamSgkPrimi"), true],
        ["İşveren istisnası (−)", t("isverenIstisna")], ["Ödenecek SGK primi", t("netOdenecekSgkPrimi"), true],
      ])}
      ${tablo("Vergi (muhtasar)", [
        ["GV matrahı", t("gvMatrahi")], ["Hesaplanan gelir vergisi", t("gelirVergisi")], ["Asgari ücret GV istisnası (−)", t("asgariIstisna")],
        ["Ödenecek gelir vergisi", t("odenecekGv"), true], ["Damga vergisi", t("damga"), true],
      ])}
      ${tablo("Ödemeler ve maliyet", [
        ["Brüt ücretler toplamı", t("brutToplam")], ["Kesintiler (avans, icra vb.)", t("sairKesinti")],
        ["Net ödenecek", t("netOdenecek"), true], ["İşveren payları (SGK + işsizlik − istisna)", t("isverenSgk", "isverenIssizlik") - t("isverenIstisna")],
        ["Toplam işveren maliyeti", t("toplamMaliyet"), true],
      ])}
    </div>
    <h2 style="margin-top:${kompakt ? "4mm" : "8mm"}">Şube dağılımı</h2>
    <table style="font-size:${kompakt ? "7.5pt" : "8.5pt"}"><tr><th style="text-align:left">Şube</th><th style="text-align:left">SGK işyeri sicil no</th><th class="num">Kişi</th><th class="num">Gün</th>
      <th class="num">SGK matrahı</th><th class="num">Ödenecek SGK</th><th class="num">Ödenecek GV</th><th class="num">Damga</th></tr>${subeSatirlari}</table>
    <p class="kucuk" style="margin-top:4mm">Ödenecek SGK primi = toplam prim − işveren istisnası. Tahakkuk fişinde belge bazında yuvarlama farkı oluşabilir.</p>
  </section>`;
}

/* ---------------------------------------------------------------- 2. Yönetici Özeti (A4 Dikey) */

function bordroOzetDikeyHtml(v: CiktiVerisi): string {
  const s = v.donem.satirlar;
  const top = (...a: string[]) => s.reduce((x, r) => x + k(r, ...a), 0);
  const topGun = s.reduce((x, r) => x + r.puantaj.primGunu, 0);
  const topBrut = top("brutToplam");
  const topNet = top("netOdenecek");
  const topMaliyet = top("toplamMaliyet");
  const topKesinti = top("isciSgk", "isciIssizlik", "odenecekGv", "damga", "sairKesinti");

  const satirlarHtml = s.map((r, i) => {
    const { kanun, grup } = kisiYasalBilgi(v, r);
    const alt = [r.subeAdi, kanun ? `Kanun ${kanun}` : "", grup].filter(Boolean).join(" · ");
    const kes = k(r, "isciSgk", "isciIssizlik", "odenecekGv", "damga", "sairKesinti");
    return `<tr>
      <td class="num">${i + 1}</td>
      <td><b>${kacis(r.ad)} ${kacis(r.soyad)}</b><br><span class="kucuk">${kacis(alt)}</span></td>
      <td class="num">${r.puantaj.primGunu}</td>
      <td class="num">${tl(k(r, "brutToplam"))}</td>
      <td class="num">${tl(kes)}</td>
      <td class="num net">${tl(k(r, "netOdenecek"))}</td>
      <td class="num">${tl(k(r, "toplamMaliyet"))}</td>
    </tr>`;
  }).join("");

  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><style>${STIL}
    @page { size: A4 portrait; margin: 10mm 9mm 12mm; }
    .kpi-izgara { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3.5mm; margin: 4mm 0 5mm; }
    .kpi { border: 1px solid #cbd5e1; border-top: 2.5px solid #0e7490; border-radius: 2mm; padding: 2.5mm 3mm; background: #f8fafc; }
    .kpi .et { font-size: 7pt; color: #475569; text-transform: uppercase; letter-spacing: .02em; }
    .kpi .dg { font-size: 11pt; font-weight: 700; margin-top: 1mm; font-variant-numeric: tabular-nums; }
    .kpi .al { font-size: 7pt; color: #64748b; margin-top: .5mm; }
    table.ozet { font-size: 8pt; }
    table.ozet th { text-align: right; border-bottom: 1.5px solid #0f172a; padding: 2.5px 4px; background: #f1f5f9; font-weight: 600; }
    table.ozet th:nth-child(2) { text-align: left; }
    table.ozet td { padding: 3px 4px; border-bottom: .5px solid #cbd5e1; vertical-align: middle; }
    table.ozet thead { display: table-header-group; }
    table.ozet tr { page-break-inside: avoid; }
    table.ozet tr.toplam td { border-top: 1.5px solid #0f172a; border-bottom: 1.5px solid #0f172a; background: #e2e8f0; font-weight: 700; }
    td.net { font-weight: 700; color: #0e7490; }
    section.icmal-kompakt { margin-top: 6mm; page-break-inside: avoid; }
    .icmal-izgara { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 4mm; }
    .icmal table { font-size: 7.5pt; } .icmal td { padding: 2px 3px; border-bottom: .5px solid #cbd5e1; }
    .icmal h2 { font-size: 8.5pt; margin: 0 0 1.5mm; border-bottom: 1px solid #0f172a; padding-bottom: .5mm; }
    .icmal tr.vurgu td { font-weight: 700; border-top: 1px solid #0f172a; }
    ${v.antet.stil}
  </style></head><body>${taslakDamgasi(v)}
    ${basliklar(v, "YÖNETİCİ BORDRO ÖZETİ", ` · ${s.length} kişi`)}
    <div class="kpi-izgara">
      <div class="kpi"><div class="et">Kişi / Prim Günü</div><div class="dg">${s.length} kişi</div><div class="al">${topGun} toplam gün</div></div>
      <div class="kpi"><div class="et">Brüt Toplam</div><div class="dg">${tl(topBrut)} ₺</div><div class="al">Kesinti: ${tl(topKesinti)} ₺</div></div>
      <div class="kpi"><div class="et">Net Ödenecek</div><div class="dg" style="color:#0e7490">${tl(topNet)} ₺</div><div class="al">Ödemeye esas net</div></div>
      <div class="kpi"><div class="et">İşveren Maliyeti</div><div class="dg">${tl(topMaliyet)} ₺</div><div class="al">İstisna: ${tl(top("isverenIstisna"))} ₺</div></div>
    </div>
    <table class="ozet">
      <thead><tr><th>No</th><th>Ad Soyad / Şube · Kanun · Grup</th><th>Gün</th><th>Brüt Top.</th><th>Yasal &amp; Özel Kes.</th><th>Net Ödenecek</th><th>İşv. Maliyeti</th></tr></thead>
      <tbody>
        ${satirlarHtml}
        <tr class="toplam">
          <td></td><td>Genel Toplam (${s.length} kişi)</td>
          <td class="num">${topGun}</td><td class="num">${tl(topBrut)}</td>
          <td class="num">${tl(topKesinti)}</td><td class="num net">${tl(topNet)}</td><td class="num">${tl(topMaliyet)}</td>
        </tr>
      </tbody>
    </table>
    ${icmalHtml(v, true)}
  </body></html>`;
}

/* ---------------------------------------------------------------- 3. Tam Detaylı Döküm (A4 Yatay) */

function bordroDetayliYatayHtml(v: CiktiVerisi): string {
  const gruplar = subeGruplari(v.donem.satirlar);
  const kalemOzeti = (sozluk: Record<string, number>) =>
    Object.entries(sozluk).filter(([, d]) => d !== 0).map(([ad, d]) => `${kacis(ad)}: ${tl(d)}`).join(" · ");

  let no = 0;
  const bolumler = [...gruplar].map(([subeId, satirlar]) => {
    const sb = v.subeler.get(subeId);
    const govde = satirlar.map((s) => {
      const { p, kanun, grup } = kisiYasalBilgi(v, s);
      const odemeler = kalemOzeti(s.puantaj.odemeler);
      const kesintiler = kalemOzeti(s.puantaj.kesintiler);
      const altNot = [
        odemeler ? `<b>Ek Öd.:</b> ${odemeler}` : "",
        kesintiler ? `<b>Kes.:</b> ${kesintiler}` : "",
        s.izin ? `<b>İzin:</b> ${kacis(s.izin.ozet)}${s.izin.neden ? ` (Kod ${kacis(s.izin.neden)})` : ""}` : "",
      ].filter(Boolean).join(" &nbsp;|&nbsp; ");
      const sgkDevirEksi = k(s, "sgkDevirKullanilan");
      const sgkDevirArti = k(s, "sgkDevirYeni");
      return `<tr>
        <td class="num">${++no}</td>
        <td><b>${kacis(s.ad)} ${kacis(s.soyad)}</b><br><span class="kucuk">TC: ${kacis(p?.tc_kimlik_no ?? "—")} · SGK: ${kacis(p?.sgk_sicil_no ?? "—")}<br>Sicil ${s.personelId} · Kanun ${kacis(kanun || "—")} · ${kacis(grup)}</span></td>
        <td class="num">${s.puantaj.primGunu}<br><span class="kucuk">FM1: ${kacis(s.puantaj.fm1Saat || "0")}<br>FM2: ${kacis(s.puantaj.fm2Saat || "0")}</span></td>
        <td class="num">${tl(s.ucretKurus)}<br><span class="kucuk">${s.tahakkukSekli === "BRÜT" ? "Brüt" : "Net"}</span></td>
        <td class="num">${tlBos(k(s, "aylikBrut"))}<br>${tlBos(k(s, "fazlaMesaiBrut"))}<br>${tlBos(k(s, "sairOdemeBrut"))}</td>
        <td class="num b">${tl(k(s, "brutToplam"))}</td>
        <td class="num">${tl(k(s, "sgkMatrahi"))}<br><span class="kucuk">− ${tl(sgkDevirEksi)}<br>+ ${tl(sgkDevirArti)}</span></td>
        <td class="num">${tl(k(s, "isciSgk"))}<br>${tl(k(s, "isciIssizlik"))}</td>
        <td class="num">${tl(k(s, "gvMatrahi"))}<br><span class="kucuk">Küm: ${tl(k(s, "devirMatrahSonra"))}</span></td>
        <td class="num">${tl(k(s, "gelirVergisi"))}<br><span class="kucuk">İst: ${tl(k(s, "asgariIstisna"))}</span><br><b>${tl(k(s, "odenecekGv"))}</b></td>
        <td class="num">${tl(k(s, "damga"))}<br>${tlBos(k(s, "sairKesinti"))}</td>
        <td class="num net">${tl(k(s, "netOdenecek"))}</td>
        <td class="num">${tl(k(s, "isverenSgk", "isverenIssizlik"))}<br><span class="kucuk">İst: ${tl(k(s, "isverenIstisna"))}</span></td>
        <td class="num b">${tl(k(s, "toplamMaliyet"))}</td>
        <td class="imza"></td>
      </tr>${altNot ? `<tr class="kalem-alt"><td></td><td colspan="14">${altNot}</td></tr>` : ""}`;
    }).join("");

    const tt = (...a: string[]) => satirlar.reduce((x, r) => x + k(r, ...a), 0);
    return `<section class="sube">
      ${basliklar(v, "TAM DETAYLI ÜCRET BORDROSU", ` · Şube: ${kacis(sb ? `${sb.kod} ${sb.ad}` : "")}${sb?.sgk_sicil_no ? ` · SGK işyeri: ${kacis(sb.sgk_sicil_no)}` : ""}`)}
      <table class="detay">
        <thead><tr>
          <th>No</th><th>Personel / TC · SGK · Kanun · Grup</th><th>Gün<br>FM1/FM2</th><th>Ücret</th>
          <th>Maaş Brüt<br>FM Brüt<br>Ek Öd. Brüt</th><th>Brüt Top.</th>
          <th>SGK Mat.<br>Dev.(−/+)</th><th>İşçi SGK<br>İşsizlik</th>
          <th>GV Mat.<br>Küm. GV</th><th>GV<br>A.Ü. İst.<br>Öd. GV</th>
          <th>Damga<br>Sair Kes.</th><th>Net<br>Ödenecek</th>
          <th>İşv. SGK+İşs.<br>İşv. İst.</th><th>İşveren<br>Maliyeti</th><th class="imza">İmza</th>
        </tr></thead>
        <tbody>
          ${govde}
          <tr class="toplam">
            <td></td><td><b>Şube Toplamı (${satirlar.length} kişi)</b></td>
            <td class="num">${satirlar.reduce((x, r) => x + r.puantaj.primGunu, 0)}</td><td></td>
            <td class="num">${tl(tt("aylikBrut"))}<br>${tl(tt("fazlaMesaiBrut"))}<br>${tl(tt("sairOdemeBrut"))}</td>
            <td class="num">${tl(tt("brutToplam"))}</td>
            <td class="num">${tl(tt("sgkMatrahi"))}<br>− ${tl(tt("sgkDevirKullanilan"))}<br>+ ${tl(tt("sgkDevirYeni"))}</td>
            <td class="num">${tl(tt("isciSgk"))}<br>${tl(tt("isciIssizlik"))}</td>
            <td class="num">${tl(tt("gvMatrahi"))}</td>
            <td class="num">${tl(tt("gelirVergisi"))}<br>${tl(tt("asgariIstisna"))}<br>${tl(tt("odenecekGv"))}</td>
            <td class="num">${tl(tt("damga"))}<br>${tl(tt("sairKesinti"))}</td>
            <td class="num net">${tl(tt("netOdenecek"))}</td>
            <td class="num">${tl(tt("isverenSgk", "isverenIssizlik"))}<br>${tl(tt("isverenIstisna"))}</td>
            <td class="num">${tl(tt("toplamMaliyet"))}</td><td></td>
          </tr>
        </tbody>
      </table>
    </section>`;
  }).join("");

  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><style>${STIL}
    @page { size: A4 landscape; margin: 8mm 6mm 11mm; }
    table.detay { font-size: 6.4pt; }
    table.detay th { font-weight: 600; text-align: right; border-bottom: 1.5px solid #111; padding: 2px 2.5px; vertical-align: bottom; background: #f1f5f9; }
    table.detay th:nth-child(2) { text-align: left; }
    table.detay td { padding: 2px 2.5px; border-bottom: .5px solid #cbd5e1; vertical-align: top; line-height: 1.28; }
    table.detay tr.kalem-alt td { font-size: 6pt; color: #334155; background: #f8fafc; padding: 1.5px 4px 2.5px; border-bottom: .75px solid #94a3b8; }
    table.detay thead { display: table-header-group; }
    table.detay tr { page-break-inside: avoid; }
    td.b { font-weight: 700; }
    td.net { font-weight: 700; color: #0e7490; }
    .imza { width: 17mm; }
    tr.toplam td { border-top: 1.25px solid #111; border-bottom: 1.5px solid #111; font-weight: 700; background: #e2e8f0; }
    section.sube + section.sube { page-break-before: always; }
    section.icmal { page-break-before: always; }
    .icmal-izgara { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6mm; margin-top: 4mm; }
    .icmal table { font-size: 8.5pt; } .icmal td { padding: 3px 4px; border-bottom: .5px solid #ccc; }
    .icmal h2 { font-size: 9.5pt; margin: 0 0 2mm; border-bottom: 1px solid #111; }
    .icmal tr.vurgu td { font-weight: 700; border-top: 1px solid #111; }
    ${v.antet.stil}
  </style></head><body>${taslakDamgasi(v)}${bolumler}${icmalHtml(v)}</body></html>`;
}

/* ---------------------------------------------------------------- 4. Kişi Bazlı Resmi Bordro (A4 Dikey) */

function bordroKisiDikeyHtml(v: CiktiVerisi): string {
  const sayfalar = v.donem.satirlar.map((s) => {
    const { p, kanun, grup } = kisiYasalBilgi(v, s);
    const sb = v.subeler.get(s.subeId);
    const kazanclar: Array<[string, string, number]> = [
      [`Aylık / Günlük Ücret (${s.puantaj.primGunu} gün)`, "—", k(s, "aylikBrut")],
    ];
    for (const x of kalemler(s)) {
      const ad = x.ad === "F.MESAİ 1"
        ? `Fazla Mesai %50 (${s.puantaj.fm1Saat.replace(".", ",")} saat)`
        : x.ad === "F.MESAİ 2"
          ? `Fazla Mesai (${s.puantaj.fm2Saat.replace(".", ",")} saat)`
          : x.ad;
      kazanclar.push([ad, x.net && Number(x.net) !== 0 ? tl(kurusDegeri(x.net)) : "—", kurusDegeri(x.brut)]);
    }
    const kesintiler: Array<[string, number]> = [
      ["SGK İşçi Payı", k(s, "isciSgk")],
      ["İşsizlik Sigortası İşçi Payı", k(s, "isciIssizlik")],
      ["Gelir Vergisi", k(s, "gelirVergisi")],
      ["Asgari Ücret GV İstisnası (−)", -k(s, "asgariIstisna")],
      ["Damga Vergisi", k(s, "damga")],
      ...Object.entries(s.puantaj.kesintiler).map(([ad, d]) => [ad, d] as [string, number]),
    ];
    const brutTop = k(s, "brutToplam");
    const net = k(s, "netOdenecek");
    const kesintiTop = brutTop - net;
    const maliyet = k(s, "toplamMaliyet");

    return `<section class="kisi-sayfa">
      ${basliklar(v, "RESMİ ÜCRET BORDROSU")}
      <table class="kimlik">
        <tr>
          <td><span class="et">Adı Soyadı</span><br><b>${kacis(s.ad)} ${kacis(s.soyad)}</b></td>
          <td><span class="et">TC Kimlik No</span><br><b>${kacis(p?.tc_kimlik_no ?? "—")}</b></td>
          <td><span class="et">SGK Sicil No</span><br><b>${kacis(p?.sgk_sicil_no ?? "—")}</b></td>
          <td><span class="et">Kanun No</span><br><b>${kacis(kanun || "—")}</b></td>
        </tr>
        <tr>
          <td><span class="et">Şube / SGK İşyeri</span><br><b>${kacis(sb ? `${sb.kod} ${sb.ad}` : "—")}</b>${sb?.sgk_sicil_no ? `<br><span class="kucuk">${kacis(sb.sgk_sicil_no)}</span>` : ""}</td>
          <td><span class="et">Çalışma Lokasyonu</span><br><b>${kacis(s.lokasyonAdi || "—")}</b></td>
          <td><span class="et">Görev</span><br><b>${kacis(p?.gorev ?? "—")}</b></td>
          <td><span class="et">Personel Grubu</span><br><b>${kacis(grup)}</b></td>
        </tr>
        <tr>
          <td><span class="et">İşe Giriş / Çıkış</span><br><b>${tarih(s.iseGiris)}</b>${s.istenCikis ? ` / <b>${tarih(s.istenCikis)}</b>` : ""}</td>
          <td><span class="et">Ücret (${s.tahakkukSekli === "BRÜT" ? "Brüt" : "Net"} / ${s.ucretSekli === "GÜNLÜK" ? "Günlük" : "Aylık"})</span><br><b>${tl(s.ucretKurus)} TL</b></td>
          <td colspan="2"><span class="et">IBAN</span><br><b>${kacis(p?.iban ?? "—")}</b></td>
        </tr>
      </table>

      <div class="kpi4">
        <div class="k"><div class="et">Brüt Toplam</div><div class="dg">${tl(brutTop)} ₺</div></div>
        <div class="k"><div class="et">Toplam Kesinti</div><div class="dg">${tl(kesintiTop)} ₺</div></div>
        <div class="k vurgu"><div class="et">Net Ödenecek</div><div class="dg">${tl(net)} ₺</div></div>
        <div class="k"><div class="et">İşveren Maliyeti</div><div class="dg">${tl(maliyet)} ₺</div></div>
      </div>

      <div class="iki">
        <div>
          <h3>Kazançlar</h3>
          <table class="kalem">
            <thead><tr><th>Kalem</th><th class="num">Net</th><th class="num">Brüt</th></tr></thead>
            <tbody>
              ${kazanclar.filter(([, , b]) => b !== 0).map(([ad, n, b]) => `<tr><td>${kacis(ad)}</td><td class="num">${n}</td><td class="num">${tl(b)}</td></tr>`).join("")}
              <tr class="toplam"><td>Brüt Toplam</td><td></td><td class="num">${tl(brutTop)}</td></tr>
            </tbody>
          </table>
        </div>
        <div>
          <h3>Yasal ve Özel Kesintiler</h3>
          <table class="kalem">
            <thead><tr><th>Kalem</th><th class="num">Tutar</th></tr></thead>
            <tbody>
              ${kesintiler.filter(([, d]) => d !== 0).map(([ad, d]) => `<tr><td>${kacis(ad)}</td><td class="num">${tl(d)}</td></tr>`).join("")}
              <tr class="toplam"><td>Toplam Kesinti (Net)</td><td class="num">${tl(kesintiTop)}</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="alt-bolum">
        <h3>Matrahlar, Devir ve İşveren Payları</h3>
        <table class="matrah">
          <tr>
            <td>SGK Matrahı</td><td class="num"><b>${tl(k(s, "sgkMatrahi"))}</b></td>
            <td>İşveren SGK + İşsizlik</td><td class="num"><b>${tl(k(s, "isverenSgk", "isverenIssizlik"))}</b></td>
          </tr>
          <tr>
            <td>Kullanılan / Yeni SGK Devri</td><td class="num">${tl(k(s, "sgkDevirKullanilan"))} / ${tl(k(s, "sgkDevirYeni"))}</td>
            <td>İşveren İstisnası (−)</td><td class="num">${tl(k(s, "isverenIstisna"))}</td>
          </tr>
          <tr>
            <td>GV Matrahı</td><td class="num"><b>${tl(k(s, "gvMatrahi"))}</b></td>
            <td>Ödenecek SGK Primi</td><td class="num"><b>${tl(k(s, "netOdenecekSgkPrimi"))}</b></td>
          </tr>
          <tr>
            <td>Kümülatif GV Devri</td><td class="num">${tl(k(s, "devirMatrahSonra"))}</td>
            <td>Toplam İşveren Maliyeti</td><td class="num"><b>${tl(maliyet)}</b></td>
          </tr>
          <tr>
            <td>Prim Günü / FM 1 / FM 2</td><td class="num">${s.puantaj.primGunu} gün · ${kacis(s.puantaj.fm1Saat || "0")}s · ${kacis(s.puantaj.fm2Saat || "0")}s</td>
            <td>İzin / Eksik Gün</td><td class="num">${s.izin ? kacis(`${s.izin.ozet}${s.izin.neden ? ` (Kod ${s.izin.neden})` : ""}`) : "—"}</td>
          </tr>
        </table>
      </div>

      <div class="imza-satir">
        <div class="imza-kutu"><div class="imza-cizgi"></div><b>İşveren / Yetkili</b><div class="kucuk">${kacis(v.firma.unvan)}</div></div>
        <div class="imza-kutu"><div class="imza-cizgi"></div><b>Çalışan İmza</b><div class="kucuk">${kacis(s.ad)} ${kacis(s.soyad)} · ${v.baslik} ücretimi aldım.</div></div>
      </div>
    </section>`;
  }).join("");

  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><style>${STIL}
    @page { size: A4 portrait; margin: 11mm; }
    .kisi-sayfa { font-size: 8.5pt; }
    .kisi-sayfa + .kisi-sayfa { page-break-before: always; }
    table.kimlik { margin-top: 3mm; border: 1px solid #94a3b8; }
    table.kimlik td { border: .5px solid #cbd5e1; padding: 3px 6px; vertical-align: top; }
    .et { font-size: 6.8pt; color: #475569; text-transform: uppercase; letter-spacing: .02em; }
    .kpi4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; margin: 4mm 0; }
    .kpi4 .k { border: 1px solid #cbd5e1; border-radius: 2mm; padding: 2.5mm 3mm; background: #f8fafc; }
    .kpi4 .k.vurgu { border: 1.5px solid #0e7490; background: #ecfeff; }
    .kpi4 .dg { font-size: 11pt; font-weight: 700; margin-top: 1mm; font-variant-numeric: tabular-nums; }
    .kpi4 .k.vurgu .dg { color: #0e7490; }
    .iki { display: grid; grid-template-columns: 1fr 1fr; gap: 5mm; align-items: start; margin-top: 3mm; }
    h3 { font-size: 8.5pt; margin: 0 0 1.5mm; padding-bottom: 1mm; border-bottom: 1.25px solid #0f172a; text-transform: uppercase; letter-spacing: .02em; }
    table.kalem th { text-align: left; font-size: 7.5pt; padding: 2.5px 4px; border-bottom: 1px solid #64748b; background: #f1f5f9; }
    table.kalem th.num { text-align: right; }
    table.kalem td { padding: 3px 4px; border-bottom: .5px solid #cbd5e1; font-size: 8pt; }
    table.kalem tr.toplam td { font-weight: 700; border-top: 1.25px solid #0f172a; border-bottom: 1.25px solid #0f172a; background: #f1f5f9; }
    .alt-bolum { margin-top: 6mm; }
    table.matrah { border: 1px solid #cbd5e1; font-size: 8pt; }
    table.matrah td { padding: 3.5px 6px; border: .5px solid #cbd5e1; }
    table.matrah td:nth-child(odd) { background: #f8fafc; color: #334155; width: 26%; }
    .imza-satir { display: grid; grid-template-columns: 1fr 1fr; gap: 18mm; margin-top: 22mm; }
    .imza-kutu { text-align: center; font-size: 8pt; }
    .imza-cizgi { border-top: 1px solid #111; margin-bottom: 2mm; height: 10mm; }
    ${v.antet.stil}
  </style></head><body>${taslakDamgasi(v)}${sayfalar}</body></html>`;
}

/* ---------------------------------------------------------------- 5. Nokta Vuruşlu · Dot-Matrix (ASCII · Consolas) */

const W_DOT = 132;
const cizgi = (ch = "-") => ch.repeat(W_DOT);
function sol(metin: unknown, gen: number): string {
  const s = String(metin ?? "").replace(/\s+/g, " ").trim();
  if (s.length > gen) return s.slice(0, Math.max(0, gen - 1)) + ".";
  return s.padEnd(gen, " ");
}
function sag(metin: unknown, gen: number): string {
  const s = String(metin ?? "").replace(/\s+/g, " ").trim();
  if (s.length > gen) return s.slice(0, gen);
  return s.padStart(gen, " ");
}
function asciiKutuSatir(metin: string): string {
  return `| ${sol(metin, W_DOT - 4)} |`;
}

function bordroNoktaVurusluHtml(v: CiktiVerisi): string {
  const gruplar = subeGruplari(v.donem.satirlar);
  const ustCizgi = `+${"-".repeat(W_DOT - 2)}+`;
  const baslikSutun =
    `${sol("NO", 3)}|${sol("SICIL", 6)}|${sol("AD SOYAD", 22)}|${sol("KANUN/GRUP", 14)}|${sag("GUN", 3)}|` +
    `${sag("BRUT TOP.", 11)}|${sag("ISCI SGK", 10)}|${sag("OD. GV", 10)}|${sag("DAMGA", 8)}|${sag("KESINTI", 10)}|` +
    `${sag("NET ODENECEK", 12)}|${sag("ISV.MALIYET", 12)}`;

  let no = 0;
  const bloklar: string[] = [];

  for (const [subeId, satirlar] of gruplar) {
    const sb = v.subeler.get(subeId);
    const satirlarMetin: string[] = [];
    satirlarMetin.push(cizgi("="));
    satirlarMetin.push(asciiKutuSatir(`${v.firma.unvan}   *** UCRET BORDROSU (DOT-MATRIX) ***`));
    satirlarMetin.push(asciiKutuSatir(`DONEM: ${v.baslik}   DURUM: ${v.donem.durum === "KİLİTLİ" ? "KILITLI" : "TASLAK"}   VD/VNO: ${v.firma.vergi_dairesi ?? "-"} / ${v.firma.vergi_no ?? "-"}`));
    satirlarMetin.push(asciiKutuSatir(`SUBE : ${sb ? `${sb.kod} ${sb.ad}` : "-"}   SGK ISYERI NO: ${sb?.sgk_sicil_no ?? "-"}   KISI: ${satirlar.length}`));
    satirlarMetin.push(ustCizgi);
    satirlarMetin.push(baslikSutun);
    satirlarMetin.push(cizgi("-"));

    for (const s of satirlar) {
      const { kanun, grup } = kisiYasalBilgi(v, s);
      const kg = `${kanun || "-"}/${grup.split(" ")[0]}`;
      const satir =
        `${sag(++no, 3)}|${sag(s.personelId, 6)}|${sol(`${s.ad} ${s.soyad}`, 22)}|${sol(kg, 14)}|${sag(s.puantaj.primGunu, 3)}|` +
        `${sag(tl(k(s, "brutToplam")), 11)}|${sag(tl(k(s, "isciSgk", "isciIssizlik")), 10)}|${sag(tl(k(s, "odenecekGv")), 10)}|` +
        `${sag(tl(k(s, "damga")), 8)}|${sag(tl(k(s, "sairKesinti")), 10)}|${sag(tl(k(s, "netOdenecek")), 12)}|${sag(tl(k(s, "toplamMaliyet")), 12)}`;
      satirlarMetin.push(satir);

      const od = Object.entries(s.puantaj.odemeler).filter(([, d]) => d !== 0).map(([ad, d]) => `${ad}=${tl(d)}`);
      const ks = Object.entries(s.puantaj.kesintiler).filter(([, d]) => d !== 0).map(([ad, d]) => `${ad}=${tl(d)}`);
      if (od.length || ks.length) {
        const detay = [od.length ? `EK: ${od.join(", ")}` : "", ks.length ? `KES: ${ks.join(", ")}` : ""].filter(Boolean).join(" | ");
        satirlarMetin.push(`    -> ${sol(detay, W_DOT - 7)}`);
      }
    }

    const tt = (...a: string[]) => satirlar.reduce((x, r) => x + k(r, ...a), 0);
    satirlarMetin.push(cizgi("-"));
    satirlarMetin.push(
      `${sol("", 3)}|${sol("", 6)}|${sol(`SUBE TOPLAMI (${satirlar.length})`, 22)}|${sol("", 14)}|` +
      `${sag(satirlar.reduce((x, r) => x + r.puantaj.primGunu, 0), 3)}|` +
      `${sag(tl(tt("brutToplam")), 11)}|${sag(tl(tt("isciSgk", "isciIssizlik")), 10)}|${sag(tl(tt("odenecekGv")), 10)}|` +
      `${sag(tl(tt("damga")), 8)}|${sag(tl(tt("sairKesinti")), 10)}|${sag(tl(tt("netOdenecek")), 12)}|${sag(tl(tt("toplamMaliyet")), 12)}`,
    );
    satirlarMetin.push(cizgi("="));
    bloklar.push(satirlarMetin.join("\n"));
  }

  // ASCII Bordro İcmali
  const tum = v.donem.satirlar;
  const gt = (...a: string[]) => tum.reduce((x, r) => x + k(r, ...a), 0);
  const icmalSatirlari = [
    "",
    cizgi("*"),
    asciiKutuSatir(`BORDRO ICMALI  |  ${v.firma.kod} - ${v.baslik}  |  SECILI KISI: ${tum.length}`),
    ustCizgi,
    `| ${sol("SGK MATRAHI", 24)}: ${sag(tl(gt("sgkMatrahi")), 15)} | ${sol("GV MATRAHI", 24)}: ${sag(tl(gt("gvMatrahi")), 15)} | ${sol("BRUT TOPLAM", 23)}: ${sag(tl(gt("brutToplam")), 15)} |`,
    `| ${sol("ISCI SGK + ISSIZLIK", 24)}: ${sag(tl(gt("isciSgk", "isciIssizlik")), 15)} | ${sol("HESAPLANAN GV", 24)}: ${sag(tl(gt("gelirVergisi")), 15)} | ${sol("KESINTILER", 23)}: ${sag(tl(gt("sairKesinti")), 15)} |`,
    `| ${sol("ISV. SGK + ISSIZLIK", 24)}: ${sag(tl(gt("isverenSgk", "isverenIssizlik")), 15)} | ${sol("A.U. GV ISTISNASI (-)", 24)}: ${sag(tl(gt("asgariIstisna")), 15)} | ${sol("NET ODENECEK", 23)}: ${sag(tl(gt("netOdenecek")), 15)} |`,
    `| ${sol("ISV. ISTISNASI (-)", 24)}: ${sag(tl(gt("isverenIstisna")), 15)} | ${sol("ODENECEK GV", 24)}: ${sag(tl(gt("odenecekGv")), 15)} | ${sol("ISVEREN MALIYETI", 23)}: ${sag(tl(gt("toplamMaliyet")), 15)} |`,
    `| ${sol("ODENECEK SGK PRIMI", 24)}: ${sag(tl(gt("netOdenecekSgkPrimi")), 15)} | ${sol("DAMGA VERGISI", 24)}: ${sag(tl(gt("damga")), 15)} | ${sol("", 23)}  ${sol("", 15)} |`,
    cizgi("*"),
  ].join("\n");

  const metin = [...bloklar, icmalSatirlari].join("\n\n");
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><style>
    @page { size: A4 landscape; margin: 8mm 8mm 10mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: 'Consolas', 'Courier New', monospace;
      color: #141c14;
      background-image: repeating-linear-gradient(
        to bottom,
        #ffffff 0px,
        #ffffff 12px,
        #f2f7f1 12px,
        #f2f7f1 24px
      );
    }
    .form {
      position: relative;
      padding: 2mm 7mm;
    }
    .delik-sol, .delik-sag {
      position: fixed;
      top: 0;
      bottom: 0;
      width: 5mm;
      background-image: radial-gradient(circle, #cbd5e1 1.6mm, transparent 1.7mm);
      background-size: 5mm 12.7mm;
      background-repeat: repeat-y;
      background-position: center;
      pointer-events: none;
    }
    .delik-sol { left: 0; border-right: .4pt dashed #cbd5e1; }
    .delik-sag { right: 0; border-left: .4pt dashed #cbd5e1; }
    pre {
      margin: 0;
      font-family: 'Consolas', 'Courier New', monospace;
      font-size: 7.4pt;
      line-height: 1.28;
      white-space: pre;
    }
    .taslak { position: fixed; top: 38%; left: 0; right: 0; text-align: center; font-size: 86pt; color: rgba(200,0,0,.07);
      transform: rotate(-18deg); pointer-events: none; font-weight: 700; font-family: Arial, sans-serif; }
  </style></head><body>${taslakDamgasi(v)}<div class="delik-sol"></div><div class="delik-sag"></div><div class="form"><pre>${kacis(metin)}</pre></div></body></html>`;
}

/* ---------------------------------------------------------------- Tasarım Yönlendirici */

export function bordroTasarimHtml(
  v: CiktiVerisi,
  tasarim: BordroCiktiTasarimi = "klasik_yatay",
): { html: string; yatay: boolean } {
  switch (tasarim) {
    case "ozet_dikey":
      return { html: bordroOzetDikeyHtml(v), yatay: false };
    case "detayli_yatay":
      return { html: bordroDetayliYatayHtml(v), yatay: true };
    case "kisi_bordro_dikey":
      return { html: bordroKisiDikeyHtml(v), yatay: false };
    case "nokta_vuruslu":
      return { html: bordroNoktaVurusluHtml(v), yatay: true };
    default:
      return { html: bordroDokumuHtml(v), yatay: true };
  }
}

/* ---------------------------------------------------------------- Ücret pusulası */

/** Dakika kesirli saatler: 12,5 · 7,75 */
const saatMetni = (s: number | null) => (s == null ? "—" : s.toLocaleString("tr-TR", { maximumFractionDigits: 2 }));
const tutarMetni = (kurus: number | null) => (kurus == null ? "—" : tl(kurus));

function eksikGunHtml(e: PusulaEksikGun): string {
  const satirlar = e.kayitlar.map((x) => `<tr><td><b>${x.kod}</b> ${x.ad}</td><td>${tarih(x.bas)}${x.bitis !== x.bas ? ` – ${tarih(x.bitis)}` : ""}</td><td class="num">${x.gun}</td></tr>`);
  if (e.takvimFarki) satirlar.push(`<tr><td colspan="2">Ayın gün sayısı farkı (ücret 30 gün üzerinden)</td><td class="num">${e.takvimFarki > 0 ? "+" : "−"}${Math.abs(e.takvimFarki)}</td></tr>`);
  if (e.nedensiz) satirlar.push(`<tr><td colspan="2">${e.kayitlar.length ? "Kalan gün (nedeni girilmemiş)" : "Nedeni girilmemiş"}</td><td class="num">${e.nedensiz}</td></tr>`);
  return `<table class="kalem eksik">
    <tr><th>Ücretten düşen eksik günler</th><th>Tarih</th><th class="num">Gün</th></tr>
    ${satirlar.join("")}
    <tr class="toplam"><td colspan="2">Ücretten düşen gün${e.neden ? ` (SGK neden kodu ${kacis(e.neden)})` : ""}</td><td class="num">${e.gun}</td></tr></table>`;
}

function pusulaHtml(v: CiktiVerisi, s: BordroSatiri): string {
  const { p, kanun, grup } = kisiYasalBilgi(v, s);
  const sb = v.subeler.get(s.subeId);
  const b = pusulaBilgisi(v, s);
  const kesintiler: Array<[string, number]> = [
    ["SGK işçi payı", k(s, "isciSgk")], ["İşsizlik sigortası işçi payı", k(s, "isciIssizlik")],
    ["Gelir vergisi", k(s, "gelirVergisi")], ["Asgari ücret GV istisnası (−)", k(s, "asgariIstisna")], ["Damga vergisi", k(s, "damga")],
    ...Object.entries(s.puantaj.kesintiler).map(([ad, d]) => [ad, d] as [string, number]),
  ];
  const brut = k(s, "brutToplam");
  const net = k(s, "netOdenecek");
  const kazanc = (x: PusulaKalemi, saatli: boolean) =>
    `<tr><td>${kacis(x.ad)}</td>${saatli ? `<td class="num">${saatMetni(x.saat)}</td>` : ""}<td class="num">${tutarMetni(x.net)}</td><td class="num">${tl(x.brut)}</td></tr>`;
  const ekNet = b.ekOdemeler.some((x) => x.net === null) ? null : b.ekOdemeler.reduce((t, x) => t + (x.net ?? 0), 0);

  return `<div class="pusula">
    ${basliklar(v, "ÜCRET HESAP PUSULASI")}
    <table class="bilgi"><tr>
      <td>Adı soyadı<br><b>${kacis(s.ad)} ${kacis(s.soyad)}</b></td>
      <td>TC kimlik no<br><b>${kacis(p?.tc_kimlik_no ?? "—")}</b></td>
      <td>SGK sicil no<br><b>${kacis(p?.sgk_sicil_no ?? "—")}</b></td>
      <td>İşe giriş<br><b>${tarih(s.iseGiris)}</b>${s.istenCikis ? ` · çıkış ${tarih(s.istenCikis)}` : ""}</td>
      <td>Görev / Grup<br><b>${kacis(p?.gorev ?? "—")}</b> · ${kacis(grup)}</td>
    </tr><tr>
      <td>Şube<br><b>${kacis(sb ? `${sb.kod} ${sb.ad}` : "")}</b></td>
      <td>Tabi olduğu kanun<br><b>${kacis(kanun || "—")}</b></td>
      <td>Prim günü<br><b>${s.puantaj.primGunu}</b></td>
      <td>Günlük brüt ücret<br><b>${tutarMetni(b.gunlukBrut)}</b></td>
      <td>Aylık brüt ücret (30 gün)<br><b>${tutarMetni(b.aylikBrut)}</b></td>
    </tr></table>
    <div class="ikili">
      <div class="kazanc">
        <table class="kalem"><tr><th>Ücret ve fazla mesai</th><th class="num saat">Saat</th><th class="num">Net</th><th class="num">Brüt</th></tr>
          <tr><td>${kacis(b.ucret.ad)}</td><td></td><td class="num">${tutarMetni(b.ucret.net)}</td><td class="num">${tl(b.ucret.brut)}</td></tr>
          ${b.mesailer.map((x) => kazanc(x, true)).join("")}</table>
        ${b.ekOdemeler.length ? `<table class="kalem"><tr><th>Ek ödemeler</th><th class="num">Net</th><th class="num">Brüt</th></tr>
          ${b.ekOdemeler.map((x) => kazanc(x, false)).join("")}
          <tr class="toplam"><td>Ek ödemeler toplamı</td><td class="num">${tutarMetni(ekNet)}</td><td class="num">${tl(b.ekOdemeler.reduce((t, x) => t + x.brut, 0))}</td></tr></table>` : ""}
        <table class="kalem genel"><tr class="toplam"><td>Brüt toplam</td><td class="num">${tl(brut)}</td></tr></table>
      </div>
      <div>
        <table class="kalem"><tr><th>Kesintiler</th><th class="num">Tutar</th></tr>
          ${kesintiler.filter(([, d]) => d !== 0).map(([ad, d]) => `<tr><td>${kacis(ad)}</td><td class="num">${tl(d)}</td></tr>`).join("")}
          <tr class="toplam"><td>Kesintiler toplamı</td><td class="num">${tl(brut - net)}</td></tr></table>
        ${b.eksik ? eksikGunHtml(b.eksik) : ""}
      </div>
    </div>
    <div class="alt">
      <div>SGK matrahı: <b>${tl(k(s, "sgkMatrahi"))}</b> · GV matrahı: <b>${tl(k(s, "gvMatrahi"))}</b> · Kümülatif GV matrahı: <b>${tl(k(s, "devirMatrahSonra"))}</b></div>
      <div class="net">NET ÖDENECEK: ${tl(net)} TL</div>
    </div>
    <div class="imzalar">
      <div class="beyan">Yukarıda dökümü yapılan ${v.baslik} dönemi ücretimi banka kanalıyla banka hesabıma yatırıldığını kabul ederim, ${v.baslik} dönemine ait bordromun bir nüshasını aldım.</div>
      <div class="imza-alan">İmza</div>
    </div>
  </div>`;
}

export function ucretPusulalariHtml(v: CiktiVerisi, personelIdler?: number[]): string {
  const secim = personelIdler?.length ? new Set(personelIdler) : null;
  const satirlar = v.donem.satirlar.filter((s) => !secim || secim.has(s.personelId));
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><style>${STIL}
    @page { size: A4 portrait; margin: 10mm; }
    .pusula { min-height: 136mm; padding-bottom: 4mm; border-bottom: 1px dashed #999; margin-bottom: 4mm; page-break-inside: avoid; font-size: 8.5pt; }
    .pusula:nth-child(2n) { page-break-after: always; border-bottom: none; }
    table.bilgi td { border: .5px solid #bbb; padding: 3px 5px; font-size: 7.5pt; color: #444; vertical-align: top; }
    table.bilgi b { color: #111; font-size: 8.5pt; }
    .ikili { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; margin-top: 2mm; align-items: start; }
    table.kalem th { text-align: left; border-bottom: 1px solid #111; padding: 2px 4px; }
    table.kalem th.num { text-align: right; }
    .kazanc .num { width: 19mm; } .kazanc .num.saat { width: 10mm; }
    table.kalem td { padding: 1.5px 4px; border-bottom: .5px solid #ddd; }
    table.kalem tr.toplam td { font-weight: 700; border-top: 1px solid #111; border-bottom: none; }
    .ikili table.kalem + table.kalem { margin-top: 2.5mm; }
    .ikili table.genel td { font-size: 9pt; }
    .beyan { max-width: 120mm; }
    .alt { display: flex; justify-content: space-between; align-items: center; margin-top: 3mm; font-size: 8pt; }
    .alt .net { font-size: 12pt; font-weight: 700; border: 1.5px solid #111; padding: 2mm 4mm; }
    .imzalar { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 2mm; font-size: 8pt; }
    .imza-alan { width: 55mm; border-top: 1px solid #111; text-align: center; padding-top: 1mm; margin-top: 9mm; }
    ${v.antet.stil}
  </style></head><body>${taslakDamgasi(v)}<main>${satirlar.map((s) => pusulaHtml(v, s)).join("")}</main></body></html>`;
}

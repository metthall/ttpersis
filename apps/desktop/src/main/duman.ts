/**
 * Duman testi: BORDRO_DUMAN=<çıktı klasörü> ile başlatılınca arayüzü gerçek IPC üzerinden dener,
 * sayfaların ekran görüntülerini ve sonuç raporunu klasöre yazar, sonra uygulamayı kapatır.
 * Ayrı veri klasörüyle çalıştırın: BORDRO_VERI_KLASORU=<geçici klasör>.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { app, clipboard, dialog, type BrowserWindow } from "electron";
import ExcelJS from "exceljs";
import log from "electron-log/main";
import type { BelgeIstegi } from "../shared/api";

const bekle = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function dumanTesti(
  w: BrowserWindow, klasor: string,
  ciktiUret: (tur: "dokum" | "pusula" | "excel", hedef: string, firmaId?: number) => Promise<string | null>,
  cikisPdf: (personelId: number, hedef: string) => Promise<string | null>,
  aphbXmlUret: (firmaId: number, yil: number, ay: number, klasor: string) => string[],
  muhsgkXmlUret: (firmaId: number, yil: number, ay: number, klasor: string) => string,
  belgeUret: (istek: BelgeIstegi, klasor: string) => Promise<{ dosyalar: string[]; hatalar: string[] }>,
): Promise<void> {
  const rapor: Record<string, unknown> = {};
  const js = <T>(kod: string) => w.webContents.executeJavaScript(kod, true) as Promise<T>;
  const goruntuHatalari: string[] = [];
  /** Ekran kilitliyken/kapalıyken capturePage "UnknownVizError" verebilir; test akışını durdurmaz. */
  const goruntu = async (ad: string) => {
    for (let deneme = 1; ; deneme++) {
      try {
        writeFileSync(join(klasor, `${ad}.png`), (await w.webContents.capturePage()).toPNG());
        return;
      } catch (e) {
        if (deneme === 3) { goruntuHatalari.push(`${ad}: ${String(e)}`); return; }
        await bekle(700);
      }
    }
  };
  try {
    await bekle(1500);
    rapor.ping = await js("window.api['python:ping']()");
    rapor.firmaEkle = await js("window.api['kayit:ekle']('firma', { kod: 'DENEME', unvan: 'Deneme Ticaret Ltd. Şti.', vergi_no: '1234567890' })");
    await js("window.api['kayit:ekle']('firma', { kod: 'ORNEK', unvan: 'Örnek Gıda A.Ş.' })");
    await js("window.api['kayit:guncelle']('firma', 1, { vergi_dairesi: 'Kadıköy' })");
    rapor.sube = await js("window.api['kayit:ekle']('sube', { firma_id: 1, kod: '01', ad: 'Merkez', sgk_sicil_no: '2 1234 01 01 1234567 034 12 34 000', isveren_istisna_orani: '0.02' })");
    rapor.personel = await js(`window.api['kayit:ekle']('personel', { firma_id: 1, sube_id: 1, ad: 'Deneme', soyad: 'Personel',
      tc_kimlik_no: '10000000146', ise_giris: '2026-03-01', ucret_kurus: 2807600, gorev: 'Muhasebe' })`);
    await js("window.api['kayit:ekle']('personel', { firma_id: 1, sube_id: 1, ad: 'Örnek', soyad: 'Çıkmış', ise_giris: '2025-05-01', isten_cikis: '2026-06-30', ucret_kurus: 3303000 })");
    rapor.yanlisSube = await js("window.api['kayit:ekle']('sube', { firma_id: 2, kod: '01', ad: 'X' }).then(id => window.api['kayit:ekle']('personel', { firma_id: 1, sube_id: id, ad: 'A', soyad: 'B', ise_giris: '2026-01-01' })).then(() => 'HATA: kabul edildi', e => String(e.message).replace(/^.*Error: /, ''))");
    rapor.parametreSayisi = await js("window.api['motor:parametreler']().then(p => p.setler.length)");
    rapor.yedek = await js("window.api['uygulama:yedekAl']().then(y => y.boyut > 0)");
    await js("localStorage.setItem('bordro.calisma.firma', '1')");
    rapor.hesap = await js(`window.api['motor:hesapla']({ yil: 2026, ay: 11, ucret: '28076', devirMatrah: '468777.79',
      auDevirMatrah: '280755.00', odemeler: [{ ad: 'KASA TAZMİNATI', tutar: '3500', sgkLi: false }], isverenIstisnaOrani: '0.02' })
      .then(s => ({ aylikBrut: s.aylikBrut, netOdenecek: s.netOdenecek, toplamMaliyet: s.toplamMaliyet }))`);
    rapor.denetim = await js("window.api['denetim:son'](10).then(d => d.map(x => x.tablo + ':' + x.islem))");
    rapor.kopya = await js("window.api['uygulama:kopyaAl']()");
    await js("location.reload()");
    await bekle(2500);
    rapor.anaSayfa = await js("({ firma: document.querySelectorAll('main [data-firma]').length, akis: document.querySelectorAll('main [data-adim]').length })");
    await goruntu("1-ana-sayfa");
    await js("document.querySelector('[data-hizli-hesap]').click()");
    await bekle(800);
    // Vaka 1'i arayüzden gir (Türkçe sayı biçimi + SGK'sız Kasa Tazminatı satırı)
    await js(`(() => {
      const yaz = (el, v) => {
        const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
        el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
      };
      window.__yaz = yaz;
      yaz(document.getElementById('devir'), '468.777,79');
      yaz(document.getElementById('auDevir'), '280.755,00');
      [...document.querySelectorAll('button')].find(b => b.textContent.includes('Ödeme ekle')).click();
    })()`);
    await bekle(300);
    await js(`(() => {
      const satir = [...document.querySelectorAll('select')].find(s => [...s.options].some(o => o.value === 'KASA TAZMİNATI'));
      window.__yaz(satir, 'KASA TAZMİNATI');
    })()`);
    await bekle(300);
    await js(`(() => {
      const tutar = [...document.querySelectorAll('input')].find(i => i.placeholder === '0,00');
      window.__yaz(tutar, '3.500,00');
    })()`);
    await bekle(300);
    await js("[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Hesapla').click()");
    await bekle(800);
    rapor.arayuzVaka1 = await js(`(() => {
      const oku = (ad) => [...document.querySelectorAll('span')].find(s => s.textContent === ad)?.nextElementSibling?.textContent;
      return { net: oku('Net ödenecek'), brutToplam: oku('Brüt toplam'), sgkMatrahi: oku('SGK matrahı'), maliyet: oku('Toplam maliyet') };
    })()`);
    await goruntu("1b-hizli-hesap");
    await js("document.querySelector('[role=dialog]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await bekle(500);
    const menu = async (ad: string, dosya: string) => {
      // Kapalı gruptaki ekran düğmesi de sayfada durur; grup başlıkları (aria-expanded) atlanır
      await js(`[...document.querySelectorAll('nav button:not([aria-expanded])')].find(b => b.textContent.includes('${ad}')).click()`);
      await bekle(1500);
      await goruntu(dosya);
    };
    await menu("Firmalar", "2-firmalar");
    await menu("Personel", "3-personel");
    rapor.personelKartGorunumu = await js("({ liste: document.querySelectorAll('main [data-personel]').length, ozet: document.querySelector('main h2')?.textContent })");
    await js("document.querySelector('[data-gorunum=tablo]').click()");
    await bekle(800);
    await goruntu("3b-personel-tablo");
    rapor.personelSatiri = await js("document.querySelectorAll('.ag-row[row-index]').length");
    await js("document.querySelectorAll('.ag-row[row-index] .ag-cell')[0].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))");
    await bekle(800);
    await goruntu("4-personel-karti");
    await js("[...document.querySelectorAll('[role=tab]')].find(b => b.textContent.includes('Ücret')).dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))");
    await bekle(1200);
    await goruntu("5-personel-ucret");
    rapor.brutOnizleme = await js("document.querySelector('[role=dialog]')?.textContent.includes('Tahmini') ?? false");
    await js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await bekle(500);
    // Komut kutusu: Ctrl K → personel ara → Enter ile kartı aç
    const ctrlK = "window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }))";
    await menu("Ana Sayfa", "5b-ana-sayfa");
    await js(ctrlK);
    await bekle(600);
    await js(`(() => { const i = document.querySelector('[role=dialog] input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'deneme pers');
      i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await bekle(400);
    await goruntu("5c-komut-kutusu");
    await js("document.querySelector('[role=dialog] input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))");
    await bekle(1500);
    rapor.komutKutusuKart = await js("document.querySelector('[role=dialog] [role=tab]') !== null");
    await goruntu("5d-komuttan-kart");
    await js("document.querySelector('[role=dialog]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await bekle(500);
    // Terminal paneli önizlemesi
    await js("window.dispatchEvent(new KeyboardEvent('keydown', { key: '`', code: 'Backquote', ctrlKey: true, bubbles: true }))");
    await bekle(500);
    await js(`(() => { const i = document.querySelector('input[placeholder^="komut"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'bordro hesapla 2026-12 --');
      i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await bekle(400);
    await goruntu("5e0-terminal-oneri");
    rapor.terminalOneri = await js("document.body.innerText.includes('--firma') && document.body.innerText.includes('Tab tamamla')");
    await js(`(() => { const i = document.querySelector('input[placeholder^="komut"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'bordro kilitle 2026-12');
      i.dispatchEvent(new Event('input', { bubbles: true })); i.form.requestSubmit(); })()`);
    await bekle(500);
    await goruntu("5e-terminal");
    rapor.terminalPaneli = await js("document.querySelector('input[placeholder^=\"komut\"]') !== null");
    await js("window.dispatchEvent(new KeyboardEvent('keydown', { key: '`', code: 'Backquote', ctrlKey: true, bubbles: true }))");
    await bekle(300);
    await menu("Yardım", "5f-yardim");
    rapor.yardimTerminal = await js("document.body.innerText.includes('Terminal, uygulamanın altında')");
    await bekle(300);
    // Gerçek komutlar
    await js("window.dispatchEvent(new KeyboardEvent('keydown', { key: '`', code: 'Backquote', ctrlKey: true, bubbles: true }))");
    await bekle(500);
    for (const k of ['durum', 'bordro hesapla 2026-12', 'personel listele', 'sql SELECT COUNT(*) AS n FROM personel']) {
      await js(`(() => { const i = document.querySelector('input[placeholder^="komut"]');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(k)});
        i.dispatchEvent(new Event('input', { bubbles: true })); i.form.requestSubmit(); })()`);
      await bekle(1200);
    }
    for (const k of ['sube listele', 'tanim odeme listele', 'mesai hesapla 2026-11', 'muhasebe kapanis 2026-12', 'finans plan 2026-12', 'rapor maliyet 2026-12', 'hukuk sureler', 'multinet tarife', 'bes listele', 'ayar goster', 'bordro odeme 2026-12', 'cikis kidem Personel', 'rapor calistir fis 2026-12', 'kisi goster Personel', 'personel listele --firma Deneme Ticaret']) {
      await js(`(() => { const i = document.querySelector('input[placeholder^="komut"]');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(k)});
        i.dispatchEvent(new Event('input', { bubbles: true })); i.form.requestSubmit(); })()`);
      await bekle(900);
    }
    rapor.terminalEk = await js("(document.body.innerText.match(/✗/g) || []).length");
    rapor.terminalEkMetin = await js("[...document.body.innerText.matchAll(/✗[^\\n]*/g)].map(m => m[0]).slice(0, 8)");
    await goruntu("5g-terminal-gercek");
    rapor.terminalGercek = await js("document.body.innerText.includes('Hiçbir kayıt yazılmadı') && document.body.innerText.includes('1 satır')");
    await js("window.dispatchEvent(new KeyboardEvent('keydown', { key: '`', code: 'Backquote', ctrlKey: true, bubbles: true }))");
    await bekle(300);
    await menu("Tanımlar", "6-tanimlar");
    await js("[...document.querySelectorAll('[role=tab]')].find(b => b.textContent.includes('Yasal')).dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))");
    await bekle(800);
    await goruntu("7-parametreler");
    await menu("Ayarlar", "8-ayarlar");

    // Aylık bordro: Kasım 2026, API ile puantaj + arayüzden yapıştırma + kilit
    const vakaId = await js<number>(`window.api['kayit:ekle']('personel', { firma_id: 1, sube_id: 1, ad: 'Vaka', soyad: 'Bir', ise_giris: '2026-11-01',
      ucret_kurus: 2807600, ise_giris_devir_kurus: 46877779, ise_giris_au_devir_kurus: 28075500 })`);
    await js("localStorage.setItem('bordro.donem', JSON.stringify({ yil: 2026, ay: 11 }))");
    rapor.bordroVaka1 = await js(`window.api['bordro:puantajKaydet'](1, 2026, 11, [{ personelId: ${vakaId},
      puantaj: { primGunu: 30, fm1Saat: '0', fm2Saat: '0', odemeler: { 'KASA TAZMİNATI': 350000 }, kesintiler: {} } }])
      .then(s => s[0].sonuc.netOdenecek)`);
    await menu("Aylık Bordro", "9-bordro");
    // Elle düzenlemeyi yapıştırmadan ayrı sına. Eski değer ekranda kalıp DB'ye geri yazılmamalı.
    const mesaiHucre = '.ag-row[row-index="0"] [col-id="fm1"]';
    const mesaiKutu = await js<{ x: number; y: number }>(`(() => {
      const r = document.querySelector('${mesaiHucre}').getBoundingClientRect();
      return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
    })()`);
    for (const type of ["mouseDown", "mouseUp"] as const) {
      w.webContents.sendInputEvent({ type, ...mesaiKutu, button: "left", clickCount: 1 });
    }
    await bekle(250);
    w.webContents.selectAll();
    await w.webContents.insertText("2,75");
    w.webContents.sendInputEvent({ type: "keyDown", keyCode: "Enter" });
    w.webContents.sendInputEvent({ type: "keyUp", keyCode: "Enter" });
    await bekle(700);
    const elleGiris = await js<boolean>(`(async () => {
      const hucre = document.querySelector('${mesaiHucre}');
      const id = hucre.closest('.ag-row').getAttribute('row-id');
      const ay = await window.api['bordro:getir'](1, 2026, 11);
      return hucre.innerText.trim() === '2,75' && ay.satirlar.find(s => s.anahtar === id)?.puantaj.fm1Saat === '2.75';
    })()`);
    if (!elleGiris) throw new Error("Aylık bordroda elle girilen mesai korunamadı");
    rapor.bordroElleGiris = elleGiris;
    // Gerçek giriş olaylarıyla: hücreye tıkla (düzenleme başlar), Esc ile çık, panodan yapıştır
    const kutu = await js<{ x: number; y: number }>(`(() => {
      const r = document.querySelector('.ag-row[row-index="0"] [col-id="gun"]').getBoundingClientRect();
      return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
    })()`);
    w.webContents.sendInputEvent({ type: "mouseDown", x: kutu.x, y: kutu.y, button: "left", clickCount: 1 });
    w.webContents.sendInputEvent({ type: "mouseUp", x: kutu.x, y: kutu.y, button: "left", clickCount: 1 });
    await bekle(300);
    w.webContents.sendInputEvent({ type: "keyDown", keyCode: "Escape" });
    w.webContents.sendInputEvent({ type: "keyUp", keyCode: "Escape" });
    await bekle(300);
    const SEKME = String.fromCharCode(9);
    const SATIR = String.fromCharCode(13, 10);
    clipboard.writeText(["25", "10"].join(SEKME) + SATIR + ["20", "2,5"].join(SEKME) + SATIR);
    w.webContents.paste();
    await bekle(1200);
    rapor.yapistirma = await js("window.api['bordro:getir'](1, 2026, 11).then(d => d.satirlar.map(s => s.ad + ':' + s.puantaj.primGunu + '/' + s.puantaj.fm1Saat))");
    await goruntu("10-bordro-yapistirma");
    rapor.taslakCikti = await ciktiUret("pusula", join(klasor, "12-pusula-taslak.pdf")).then(() => "tamam");
    rapor.kilit = await js("window.api['bordro:kilitle'](1, 2026, 11).then(() => 'kilitlendi', e => String(e.message).replace(/^.*Error: /, ''))");
    await js("location.reload()");
    await bekle(2500);
    await menu("Aylık Bordro", "11-bordro-kilitli");
    await menu("Personel", "11a-personel");
    await js("document.querySelector('[data-gorunum=kart]').click()");
    await bekle(1000);
    rapor.personelSonBordro = await js("document.querySelector('main tbody')?.querySelectorAll('tr').length ?? 0");
    await goruntu("11b-personel-ozet");
    // Hesap ayrı iş parçacığında: taslak ay hesaplanırken ana süreç yanıt verir; okuma/yazma sırası korunur
    rapor.okumaIsciSirasi = await js(`(async () => {
      const p = (await window.api['kayit:liste']('personel', { firma_id: 1 }))[0];
      const net = (d) => d.satirlar.find(s => s.personelId === p.id)?.sonuc?.netOdenecek;
      const bitis = [];
      const iz = (ad, soz) => soz.then(v => { bitis.push(ad); return v; });
      const once = iz('okuma1', window.api['bordro:getir'](1, 2027, 1));
      const yaz = iz('yazma', window.api['kayit:guncelle']('personel', p.id, { ucret_kurus: p.ucret_kurus + 100000 }));
      const sonra = iz('okuma2', window.api['bordro:getir'](1, 2027, 1));
      const [a, , b] = await Promise.all([once, yaz, sonra]);
      await window.api['kayit:guncelle']('personel', p.id, { ucret_kurus: p.ucret_kurus });
      const hata = await window.api['bordro:getir'](1, 1999, 1).then(() => 'hata yok', e => String(e.message).replace(/^.*Error: /, '').slice(0, 60));
      return { sira: bitis.join(','), once: net(a), sonra: net(b), hata, tamam: bitis.join(',') === 'okuma1,yazma,okuma2' && Number(net(b)) > Number(net(a)) };
    })()`);
    if (!(rapor.okumaIsciSirasi as { tamam?: boolean }).tamam) throw new Error("Okuma sırası duman kontrolü tutmadı: " + JSON.stringify(rapor.okumaIsciSirasi));
    // Dar menü: yalnız simgeler; gezinme çalışmalı, tercih yeniden yüklemede korunmalı
    // genişlik sınıftan okunur: pencere örtülüyken geçiş animasyonu ilerlemeyebilir
    const menuDurumu = () => js<{ hal: string; genislik: number; yazi: string }>(`(() => { const m = document.querySelector('[data-menu]');
      return { hal: m.dataset.menu, genislik: m.classList.contains('w-16') ? 64 : m.classList.contains('w-64') ? 256 : 0, yazi: m.querySelector('nav').textContent.trim() }; })()`);
    await js("document.querySelector('[data-menu-daralt]').click()");
    await bekle(600);
    await js("document.querySelector('[data-menu] nav button[aria-label=Bordro]').click()");
    await bekle(400);
    await js("[...document.querySelectorAll('[role=dialog] button')].find(b => b.textContent.trim() === 'Aylık Bordro').click()");
    await bekle(1200);
    await goruntu("31-dar-menu-bordro");
    await js("location.reload()");
    await bekle(2500);
    await js("document.querySelector('[data-menu] nav button[aria-label=Personel]').click()");
    await bekle(1200);
    await goruntu("32-dar-menu-personel");
    const dar = await menuDurumu();
    await js("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true }))");
    await bekle(600);
    const genis = await menuDurumu();
    rapor.darMenu = { dar, genis };
    if (!(dar.hal === "dar" && dar.genislik === 64 && dar.yazi === "" && genis.hal === "genis" && genis.genislik === 256)) {
      throw new Error("Dar menü duman kontrolü tutmadı: " + JSON.stringify(rapor.darMenu));
    }
    // Görünüm: üst çubuktan koyu mod ve renk temaları
    const tikla = async (secici: string) => { await js(`document.querySelector('${secici}').click()`); await bekle(500); };
    const gorunum = () => js<{ koyu: boolean; renk: string; ana: string }>(`({ koyu: document.documentElement.classList.contains('dark'),
      renk: document.documentElement.dataset.renk ?? 'turkuaz', ana: getComputedStyle(document.body).backgroundColor })`);
    await tikla("[data-tema-hizli]");
    await goruntu("23-koyu-personel");
    const koyu = await gorunum();
    await tikla("[data-tema-ac]");
    await tikla("[data-tema-renk=menekse]");
    await goruntu("24-koyu-tema-secici");
    await js("document.querySelector('[role=dialog]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await bekle(500);
    await menu("Aylık Bordro", "25-koyu-menekse-bordro");
    await menu("Ana Sayfa", "26-koyu-menekse-ana");
    await tikla("[data-tema-ac]");
    await tikla("[data-tema-mod=acik]");
    await tikla("[data-tema-renk=bordo]");
    await goruntu("27-acik-tema-secici");
    await js("document.querySelector('[role=dialog]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await bekle(500);
    await goruntu("28-acik-bordo-ana");
    await menu("Aylık Bordro", "29-acik-bordo-bordro");
    const acik = await gorunum();
    await tikla("[data-tema-ac]");
    await tikla("[data-tema-renk=turkuaz]");
    await js("document.querySelector('[role=dialog]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await bekle(500);
    // Hazır temalar: her paket zemin rengini ve koyu/açık modu belirler
    const paketler: Record<string, unknown> = {};
    await tikla("[data-tema-ac]");
    await goruntu("33-tema-secici-hazir");
    for (const p of ["editorial", "terracotta", "obsidian", "gruvbox", "nordic", "catppuccin", "slate", "tokyo"]) {
      await tikla(`[data-tema-paket=${p}]`);
      paketler[p] = await gorunum();
    }
    await tikla("[data-tema-paket=obsidian]");
    await js("document.querySelector('[role=dialog]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await bekle(500);
    await menu("Aylık Bordro", "34-obsidian-bordro");
    await menu("Ana Sayfa", "35-obsidian-ana");
    await tikla("[data-tema-ac]");
    await tikla("[data-tema-paket=editorial]");
    await js("document.querySelector('[role=dialog]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await bekle(500);
    await menu("Aylık Bordro", "36-editorial-bordro");
    await tikla("[data-tema-ac]");
    await tikla("[data-tema-mod=acik]");
    await tikla("[data-tema-renk=turkuaz]");
    await js("document.querySelector('[role=dialog]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await bekle(500);
    rapor.hazirTemalar = paketler;
    const zeminler = new Set(Object.values(paketler).map((x) => (x as { ana: string }).ana));
    if (zeminler.size !== 8) throw new Error("Hazır tema duman kontrolü tutmadı: " + JSON.stringify(paketler));
    rapor.tema = { koyu, acik, sonda: await gorunum() };
    if (!(koyu.koyu && !acik.koyu && acik.renk === "bordo")) throw new Error("Tema duman kontrolü tutmadı: " + JSON.stringify(rapor.tema));
    await menu("Personel", "30-personel");
    await js("document.querySelector('[data-gorunum=tablo]').click()");
    await bekle(300);
    await menu("Aylık Bordro", "11c-bordro");
    for (const [tur, ad] of [["dokum", "13-bordro-dokumu.pdf"], ["pusula", "14-pusulalar.pdf"], ["excel", "15-bordro.xlsx"]] as const) {
      await ciktiUret(tur, join(klasor, ad));
    }
    rapor.ciktilar = "üretildi";
    rapor.kilitSiraKontrolu = await js("window.api['bordro:kilitle'](1, 2026, 12).then(() => window.api['bordro:kilidiAc'](1, 2026, 11)).then(() => 'HATA: açıldı', e => String(e.message).replace(/^.*Error: /, ''))");
    // Zirve aktarımı: sentetik Zirve Excel'i (kişisel veri yok) -> önizleme -> aktar -> Kasım bordrosunda devir
    const zirveYolu = join(klasor, "16-zirve-ornek.xlsx");
    await zirveOrnegiYaz(zirveYolu);
    rapor.aktarimOnizleme = await js(`window.api['aktarim:onizle'](2, ${JSON.stringify(zirveYolu)})
      .then(o => ({ baslangic: o.baslangic, kisi: o.personeller.length, durum: o.personeller.map(p => p.durum), yeniSube: o.subeler.filter(s => !s.subeId).length,
        devir: o.personeller.map(p => p.aktarim_devir_kurus) }))`);
    rapor.aktarimUygula = await js(`window.api['aktarim:onizle'](2, ${JSON.stringify(zirveYolu)})
      .then(o => window.api['aktarim:uygula'](2, o.baslangic, o.subeler, o.personeller))
      .then(r => ({ eklenen: r.eklenen, subeEklenen: r.subeEklenen, yedek: !!r.yedek }))`);
    rapor.aktarimIkinci = await js(`window.api['aktarim:onizle'](2, ${JSON.stringify(zirveYolu)}).then(o => o.personeller.map(p => p.durum))`);
    rapor.aktarimBordro = await js("window.api['bordro:getir'](2, 2026, 11).then(d => d.satirlar.map(s => s.devirKaynagi + ' ' + s.devirMatrah + ' ' + s.sonuc?.netOdenecek))");
    // Toplu pusula: 300 kişi (data: URL sınırını aşan büyüklük)
    await js(`(async () => {
      const sube = (await window.api['kayit:liste']('sube', { firma_id: 2 }))[0].id;
      for (let i = 0; i < 300; i++) await window.api['kayit:ekle']('personel', { firma_id: 2, sube_id: sube, ad: 'Toplu', soyad: 'P' + i, ise_giris: '2025-01-01', ucret_kurus: 3000000 + i * 100 });
    })()`);
    const t0 = Date.now();
    rapor.topluPusula = await ciktiUret("pusula", join(klasor, "17-toplu-pusula.pdf"), 2).then(() => `tamam ${Date.now() - t0} ms`, (e) => String(e));
    await js("localStorage.setItem('bordro.calisma.firma', '2')");
    await js("location.reload()");
    await bekle(2500);
    await menu("Zirve Aktarımı", "16-aktarim");

    // Excel Aktarım (eşleştirmeli): sentetik personel listesi, bilerek bozuk hücrelerle (kişisel veri yok)
    const iceYolu = join(klasor, "16b-ice-ornek.xlsx");
    await iceOrnegiYaz(iceYolu, await js<string>("window.api['kayit:liste']('sube', { firma_id: 2 }).then(l => l[0].kod)"));
    // Boş şablon: her tür için üretilip geri okunur (zorunlu başlıklar * ile)
    const asilKaydet = dialog.showSaveDialog;
    const sablonlar: Record<string, unknown> = {};
    try {
      for (const tur of ["personel", "izin", "avans", "puantaj", "kalem", "icra"]) {
        const hedef = join(klasor, `16f-sablon-${tur}.xlsx`);
        dialog.showSaveDialog = (async () => ({ canceled: false, filePath: hedef })) as typeof dialog.showSaveDialog;
        sablonlar[tur] = await js(`window.api['ice:sablonBos']('${tur}').then(y => window.api['ice:oku'](y))
          .then(d => d.basliklar.length + ' sütun, ' + d.basliklar.filter(b => b.endsWith('*')).length + ' zorunlu')`);
      }
    } finally {
      dialog.showSaveDialog = asilKaydet;
    }
    rapor.iceSablonlar = sablonlar;
    const asilSecici = dialog.showOpenDialog;
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [iceYolu] })) as typeof dialog.showOpenDialog;
    try {
      await menu("Excel Aktarım", "16c-ice-alanlar");
      await js("[...document.querySelectorAll('main button')].find(b => b.textContent.includes('Excel seç')).click()");
      await bekle(6000);
      await goruntu("16d-ice-eslestirme");
      await goruntu("16d-ice-eslestirme");
      await js("[...document.querySelectorAll('[role=tab]')].find(b => b.textContent.includes('Önizleme')).dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))");
      await bekle(1500);
      await goruntu("16e-ice-onizleme");
      await goruntu("16e-ice-onizleme");
      rapor.iceEkran = await js("({ satir: document.querySelectorAll('main .ag-row[row-index]').length, dugme: [...document.querySelectorAll('main button')].map(b => b.textContent.trim()).find(t => t.startsWith('Aktar (')) })");
    } finally {
      dialog.showOpenDialog = asilSecici;
    }
    rapor.iceAktarim = await js(`(async () => {
      const d = await window.api['ice:oku'](${JSON.stringify(iceYolu)});
      const secim = { tur: 'personel', guncelle: true, eslesme: { tc: { sutun: 0 }, ad: { sutun: 1 }, soyad: { sutun: 2 },
        ise_giris: { sutun: 3 }, ucret: { sutun: 4 }, sube: { sabit: (await window.api['kayit:liste']('sube', { firma_id: 2 }))[0].kod } } };
      const o = await window.api['ice:denetle'](2, d.anahtar, secim);
      const r = await window.api['ice:uygula'](2, d.anahtar, secim, o.satirlar.map(x => x.id));
      const ikinci = await window.api['ice:denetle'](2, d.anahtar, secim);
      await window.api['ice:eslesmeKaydet']({ ad: 'Duman', tur: 'personel', baslikSatiri: 1, eslesme: { tc: { baslik: 'Kimlik' } } });
      const eslesme = (await window.api['ice:eslesmeler']()).length;
      await window.api['ice:eslesmeSil']('personel', 'Duman');
      return { satir: d.satirSayisi, durum: o.satirlar.map(x => x.durum), uyumsuz: o.alanlar.filter(a => a.uyumsuz).map(a => a.alan),
        eklenen: r.eklenen, yedek: !!r.yedek, ikinci: ikinci.satirlar.map(x => x.durum), eslesme };
    })()`);

    // İzin + avans: firma 2'de Aralık (taslak) -> prim günü ve AVANS KESİNTİSİ; firma 1 Kasım kilitli -> red
    rapor.izinAvans = await js(`(async () => {
      const p = (await window.api['kayit:liste']('personel', { firma_id: 2, tc_kimlik_no: '10000000146' }))[0];
      await window.api['kayit:ekle']('izin', { personel_id: p.id, tur: 'ÜCRETSİZ', baslangic: '2026-12-01', bitis: '2026-12-02', gun: 2 });
      await window.api['kayit:ekle']('izin', { personel_id: p.id, tur: 'YILLIK', baslangic: '2026-12-14', bitis: '2026-12-18',
        gun: await window.api['izin:gunOner']('YILLIK', '2026-12-14', '2026-12-18') });
      await window.api['kayit:ekle']('avans', { personel_id: p.id, tarih: '2026-12-05', tutar_kurus: 100000, kesinti_donemi: '2026-12' });
      const s = (await window.api['bordro:getir'](2, 2026, 12)).satirlar.find(x => x.personelId === p.id);
      const cakisma = await window.api['kayit:ekle']('izin', { personel_id: p.id, tur: 'RAPOR', baslangic: '2026-12-02', bitis: '2026-12-03', gun: 2 })
        .then(() => 'HATA: kabul edildi', e => String(e.message).replace(/^.*Error: /, ''));
      const kilitli = await window.api['kayit:ekle']('izin', { personel_id: 1, tur: 'RAPOR', baslangic: '2026-11-10', bitis: '2026-11-10', gun: 1 })
        .then(() => 'HATA: kabul edildi', e => String(e.message).replace(/^.*Error: /, ''));
      const yillik = (await window.api['izin:yillik'](2, '2026-12-31', p.id))[0];
      return { gun: s.puantaj.primGunu, izin: s.izin, avans: s.puantaj.kesintiler['AVANS KESİNTİSİ'], net: s.sonuc?.netOdenecek,
        cakisma, kilitli, yillik: { hak: yillik.hakEdilen, kullanilan: yillik.kullanilan, kalan: yillik.kalan } };
    })()`);
    // BES: aynı kişi Aralık, oran %5 -> floor(SGK matrahı × 5/100); tutar modu (asgarinin üstü) -> girilen tutar; elle değer korunur
    rapor.bes = await js(`(async () => {
      const p = (await window.api['kayit:liste']('personel', { firma_id: 2, tc_kimlik_no: '10000000146' }))[0];
      await window.api['kayit:guncelle']('firma', 2, { otomatik_bes: 'DAHIL' });
      const satir = async () => (await window.api['bordro:getir'](2, 2026, 12)).satirlar.find(x => x.personelId === p.id);
      await window.api['kayit:guncelle']('personel', p.id, { bes_uygula: 1, bes_sekli: 'ORAN', bes_orani: '5' });
      let s = await satir();
      const oran = { bes: s.puantaj.kesintiler['BES KESİNTİSİ'], beklenen: Math.floor(Number(s.sonuc.sgkMatrahi) * 5 / 100) * 100, elle: s.puantaj.besElle };
      await window.api['kayit:guncelle']('personel', p.id, { bes_sekli: 'TUTAR', bes_orani: null, bes_tutar_kurus: 900000 });
      s = await satir();
      const tutar = s.puantaj.kesintiler['BES KESİNTİSİ'];
      await window.api['kayit:guncelle']('personel', p.id, { bes_uygula: 0 });
      s = await satir();
      await window.api['kayit:guncelle']('firma', 2, { otomatik_bes: 'OTOMATIK' });
      return { oran, tutar, kapali: s.puantaj.kesintiler['BES KESİNTİSİ'] ?? 0,
        tamam: oran.bes === oran.beklenen && tutar === 900000 && !(s.puantaj.kesintiler['BES KESİNTİSİ']) };
    })()`);
    if (!(rapor.bes as { tamam?: boolean })?.tamam) throw new Error("BES duman kontrolü tutmadı: " + JSON.stringify(rapor.bes));

    // Her ay tekrarlanan kalem: Kasım'da Kasa + Teşvik -> Aralık'ta yalnız Kasa (otomatik); elle değişiklik ve 0
    rapor.tekrar = await js(`(async () => {
      const p = (await window.api['kayit:liste']('personel', { firma_id: 2, tc_kimlik_no: '10000000146' }))[0];
      const bos = { primGunu: 30, fm1Saat: '0', fm2Saat: '0', kesintiler: {}, elleTekrar: [] };
      await window.api['bordro:puantajKaydet'](2, 2026, 11, [{ personelId: p.id, puantaj: { ...bos, elleTekrar: ['o:KASA TAZMİNATI'], odemeler: { 'KASA TAZMİNATI': 350000, 'TEŞVİK PRİMİ': 125000 } } }]);
      const aralik = async () => (await window.api['bordro:getir'](2, 2026, 12));
      let b = await aralik();
      const s = b.satirlar.find(x => x.personelId === p.id);
      const oto = { odemeler: s.puantaj.odemeler, elle: s.puantaj.elleTekrar, kaynak: s.tekrar['o:KASA TAZMİNATI'], tekrarKalemleri: b.tekrarKalemleri.length };
      const [d] = await window.api['bordro:puantajKaydet'](2, 2026, 12, [{ personelId: p.id, puantaj: { ...s.puantaj, elleTekrar: ['o:KASA TAZMİNATI'], odemeler: {} } }]);
      const sifir = d.puantaj.odemeler['KASA TAZMİNATI'] ?? 0;
      const [g] = await window.api['bordro:puantajKaydet'](2, 2026, 12, [{ personelId: p.id, puantaj: { ...d.puantaj, elleTekrar: [] } }]);
      return { oto, sifir, geri: g.puantaj.odemeler['KASA TAZMİNATI'],
        tamam: oto.odemeler['KASA TAZMİNATI'] === 350000 && !oto.odemeler['TEŞVİK PRİMİ'] && sifir === 0 && g.puantaj.odemeler['KASA TAZMİNATI'] === 350000 };
    })()`);
    if (!(rapor.tekrar as { tamam?: boolean })?.tamam) throw new Error("Tekrar duman kontrolü tutmadı: " + JSON.stringify(rapor.tekrar));

    // Faz 6: icra/nafaka dosyası (otomatik kesinti), çocuk yardımı kısmi istisnası, 06111 teşviki
    rapor.faz6 = await js(`(async () => {
      const p = (await window.api['kayit:liste']('personel', { firma_id: 2, tc_kimlik_no: '10000000146' }))[0];
      await window.api['kayit:guncelle']('personel', p.id, { cocuk_sayisi: 2, cocuk_0_6_sayisi: 1, evli: 1, kanun_no: '06111' });
      const red = await window.api['kayit:ekle']('icra_dosyasi', { personel_id: p.id, tur: 'NAFAKA', baslangic: '2026-12' })
        .then(() => 'HATA: kabul edildi', e => String(e.message).replace(/^.*Error: /, ''));
      await window.api['kayit:ekle']('icra_dosyasi', { personel_id: p.id, tur: 'NAFAKA', aylik_tutar_kurus: 200000, baslangic: '2026-12' });
      const h = await window.api['kayit:ekle']('icra_dosyasi', { personel_id: p.id, tur: 'HACİZ', toplam_borc_kurus: 5000000, baslangic: '2026-12', dosya_no: '2026/1' });
      const bos = { primGunu: 30, fm1Saat: '0', fm2Saat: '0', kesintiler: {}, elleTekrar: [] };
      const [s] = await window.api['bordro:puantajKaydet'](2, 2026, 12, [{ personelId: p.id, puantaj: { ...bos, elleTekrar: ['o:ÇOCUK YARDIMI'], odemeler: { 'ÇOCUK YARDIMI': 100000 } } }]);
      const esas = Number(s.sonuc.netOdenecek) + Number(s.sonuc.sairKesinti);
      const k = s.sonuc.kalemler.find(x => x.ad === 'ÇOCUK YARDIMI');
      const sonuc = { nafaka: s.puantaj.kesintiler['NAFAKA KESİNTİSİ'], haciz: s.puantaj.kesintiler['HACİZ KESİNTİSİ'], beklenenHaciz: Math.floor(esas / 4) * 100,
        icra: s.icra[String(h)], cocukSgkDisi: k?.sgkDisi, isvIst: s.sonuc.isverenIstisna, isv: s.sonuc.isverenSgk, red };
      await window.api['kayit:guncelle']('personel', p.id, { kanun_no: '05510' });
      return { ...sonuc, tamam: sonuc.nafaka === 200000 && sonuc.haciz === sonuc.beklenenHaciz && sonuc.icra === sonuc.haciz
        && sonuc.cocukSgkDisi === '1000' && sonuc.isvIst === sonuc.isv && /aylık tutar/.test(red) };
    })()`);
    if (!(rapor.faz6 as { tamam?: boolean })?.tamam) throw new Error("Faz 6 duman kontrolü tutmadı: " + JSON.stringify(rapor.faz6));
    // Faz 7: işten çıkış (kod 04: kıdem + ihbar), kart güncellenir, çıkış ayı bordrosuna ihbar girer, döküm PDF
    rapor.faz7 = await js(`(async () => {
      const sube = (await window.api['kayit:liste']('sube', { firma_id: 2 }))[0];
      const id = await window.api['kayit:ekle']('personel', { firma_id: 2, sube_id: sube.id, ad: 'Çıkış', soyad: 'Deneme',
        ise_giris: '2022-06-01', ucret_kurus: 4000000 });
      const on = await window.api['cikis:onizle'](id, { cikisTarihi: '2026-12-15', cikisKodu: '04' });
      const h = await window.api['cikis:kaydet'](id, { cikisTarihi: '2026-12-15', cikisKodu: '04', giydirilmisBrutKurus: 6000000 });
      const p = (await window.api['kayit:liste']('personel', { id }))[0];
      const s = (await window.api['bordro:getir'](2, 2026, 12)).satirlar.find(x => x.personelId === id);
      const sonuc = { onIhbarGun: on.ihbar?.gun, kidemBrut: h.kidem?.brut, ihbar: h.ihbar?.brut, cikis: p.isten_cikis, neden: p.cikis_nedeni,
        gun: s?.puantaj.primGunu, ihbarBordro: s?.puantaj.odemeler['İHBAR TAZMİNATI'], toplam: h.toplamOdenecek, id };
      return { ...sonuc, tamam: sonuc.onIhbarGun === 56 && sonuc.kidemBrut === '272465.75' && sonuc.ihbar === '112000.00'
        && sonuc.cikis === '2026-12-15' && sonuc.neden === '04' && sonuc.gun === 15 && sonuc.ihbarBordro === 11200000 };
    })()`);
    if (!(rapor.faz7 as { tamam?: boolean })?.tamam) throw new Error("Faz 7 duman kontrolü tutmadı: " + JSON.stringify(rapor.faz7));
    rapor.cikisPdf = await cikisPdf((rapor.faz7 as { id: number }).id, join(klasor, "19-cikis-dokumu.pdf")).then(() => "tamam", (e) => String(e));
    await js("localStorage.setItem('bordro.donem', JSON.stringify({ yil: 2026, ay: 12 }))");

    // Faz 8: e-Bildirge (APHB) ve MuhSGK özeti; şubelere örnek sicil atanır, XML yazılır, mutabakat farksız olmalı
    rapor.faz8 = await js(`(async () => {
      const subeler = await window.api['kayit:liste']('sube', { firma_id: 2 });
      for (const [i, s] of subeler.entries()) await window.api['kayit:guncelle']('sube', s.id, { sgk_sicil_no: '2477207071' + String(1000000 + i).slice(1) + '0342494000' });
      await window.api['kayit:guncelle']('firma', 2, { adres: 'Deneme Mah. Örnek Cad. No:1', vergi_no: '1234567890', vergi_dairesi_kodu: '034250', telefon: '0212 555 12 34' });
      const a = await window.api['beyanname:aphb'](2, 2026, 12);
      const m = await window.api['beyanname:muhsgk'](2, 2026, 12);
      const belgeler = [...new Set(a.subeler.flatMap(s => s.bildirgeler.map(b => b.belgeTuru + '/' + b.kanun)))].sort();
      const kisi = a.subeler.reduce((t, s) => t + s.bildirgeler.reduce((z, b) => z + b.sigortalilar.length, 0), 0);
      const sonuc = { subeler: a.subeler.length, kisi, belgeler, mutabakat: m.mutabakat.map(x => x.kalem + ':' + x.fark), uyariSayisi: m.uyarilar.length,
        gv: m.ucret.odenecekGv, damga: m.damga.toplam };
      return { ...sonuc, tamam: sonuc.subeler > 0 && kisi > 0 && m.mutabakat.every(x => Number(x.fark) === 0) && belgeler.includes('1/05510') };
    })()`);
    if (!(rapor.faz8 as { tamam?: boolean })?.tamam) throw new Error("Faz 8 duman kontrolü tutmadı: " + JSON.stringify(rapor.faz8));
    const xmller = aphbXmlUret(2, 2026, 12, klasor);
    rapor.aphbXml = xmller.map((y) => {
      const x = readFileSync(y, "utf-8");
      return { dosya: basename(y), sigortali: (x.match(/<SIGORTALI /g) ?? []).length, kok: x.includes("<AYLIKBILDIRGELER>") && x.includes("</AYLIKBILDIRGELER>") };
    });
    const muhYol = muhsgkXmlUret(2, 2026, 12, klasor);
    const muh = readFileSync(muhYol).toString("latin1");
    rapor.muhsgkXml = { dosya: basename(muhYol), sigortali: (muh.match(/<sgkCalisanBilgisi>/g) ?? []).length,
      kok: muh.includes('kodVer="MUHSGK_22"') && muh.includes("</beyanname>"), iso: muh.startsWith('<?xml version="1.0" encoding="ISO-8859-9"?>') };
    await menu("Beyannameler", "19b-beyannameler");

    // Faz 9: çalışma lokasyonu + raporlar; maliyet toplamı gruplamadan bağımsız, muhasebe fişi dengede
    rapor.faz9 = await js(`(async () => {
      const lok = await window.api['kayit:ekle']('lokasyon', { firma_id: 2, kod: 'L1', ad: 'Deneme lokasyonu' });
      const ps = (await window.api['kayit:liste']('personel', { firma_id: 2 })).filter(p => !p.isten_cikis).slice(0, 5);
      for (const p of ps) await window.api['kayit:guncelle']('personel', p.id, { lokasyon_id: lok });
      const m = g => window.api['rapor:getir'](2, { tur: 'maliyet', bas: '2026-01', son: '2026-12', grup: g });
      const [ay, lk] = [await m('AY'), await m('LOKASYON')];
      const fis = await window.api['rapor:getir'](2, { tur: 'fis', yil: 2026, ay: 12 });
      const banka = await window.api['rapor:getir'](2, { tur: 'banka', yil: 2026, ay: 12 });
      const pl = await window.api['rapor:getir'](2, { tur: 'personel', tarih: '2026-12-01' });
      const sonuc = { aySatir: ay.satirlar.length, lokasyonlar: lk.satirlar.map(s => s.grup), maliyet: ay.toplam.maliyet, lokMaliyet: lk.toplam.maliyet,
        fisBorc: fis.toplam.borc, fisAlacak: fis.toplam.alacak, bankaKisi: banka.satirlar.length, personel: pl.satirlar.length };
      return { ...sonuc, tamam: sonuc.aySatir > 0 && sonuc.maliyet === sonuc.lokMaliyet && sonuc.fisBorc === sonuc.fisAlacak
        && sonuc.lokasyonlar.includes('L1 Deneme lokasyonu') && sonuc.bankaKisi > 0 && sonuc.personel > 0 };
    })()`);
    if (!(rapor.faz9 as { tamam?: boolean })?.tamam) throw new Error("Faz 9 duman kontrolü tutmadı: " + JSON.stringify(rapor.faz9));
    await js("localStorage.setItem('bordro.rapor', JSON.stringify({ tur: 'maliyet', grup: 'LOKASYON', bas: '2026-01', son: '2026-12' }))");
    await menu("Rapor Merkezi", "19c-raporlar-maliyet");

    // Faz 9 (2. kısım): örnek şablonlar yüklenir, iş sözleşmesi 2 kişiye üretilir (biri PDF), özlük dosyasına eklenir
    const sb = await js<{ sayi: number; id: number; personel: number[] }>(`(async () => {
      const l = await window.api['sablon:liste'](2);
      const p = await window.api['kayit:liste']('personel', { firma_id: 2 });
      return { sayi: l.length, id: l.find(s => s.tur === 'İŞ SÖZLEŞMESİ')?.id, personel: p.slice(0, 2).map(x => x.id) };
    })()`);
    const belgeKlasoru = join(klasor, "belgeler");
    mkdirSync(belgeKlasoru, { recursive: true });
    const p0 = sb.personel[0] as number;
    // Firma marka kiti: logo + renk + altbilgi; iş sözleşmesi ve PDF çıktıları antetli üretilir
    const logoYolu = join(klasor, "ornek-logo.png");
    const logoUrl = await js<string>(`(() => { const c = document.createElement('canvas'); c.width = 360; c.height = 110;
      const x = c.getContext('2d'); x.fillStyle = '#1E5B84'; x.fillRect(0, 0, 360, 110); x.fillStyle = '#fff';
      x.font = 'bold 48px Segoe UI'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('ÖRNEK A.Ş.', 180, 57); return c.toDataURL('image/png'); })()`);
    writeFileSync(logoYolu, Buffer.from(logoUrl.split(",")[1]!, "base64"));
    const asilLogoSecici = dialog.showOpenDialog;
    try {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [logoYolu] })) as typeof dialog.showOpenDialog;
      await js("window.api['marka:logoSec'](2)");
    } finally {
      dialog.showOpenDialog = asilLogoSecici;
    }
    rapor.marka = await js(`window.api['marka:kaydet'](2, { renk: '#1E5B84', altBilgi: 'Örnek Mahallesi Deneme Cad. No: 1 İstanbul\\nTel: 0212 000 00 00' })
      .then(() => window.api['marka:getir'](2)).then(m => ({ renk: m.renk, logo: m.logo?.slice(0, 22) }))`);
    const asilCiktiKaydet = dialog.showSaveDialog;
    try {
      for (const tur of ["pusula", "dokum"]) {
        const hedef = join(klasor, `19g-antetli-${tur}.pdf`);
        dialog.showSaveDialog = (async () => ({ canceled: false, filePath: hedef })) as typeof dialog.showSaveDialog;
        await js(`window.api['bordro:cikti'](2, 2026, 12, '${tur}')`);
      }
    } finally {
      dialog.showSaveDialog = asilCiktiKaydet;
    }
    await js("localStorage.setItem('bordro.calisma.firma', '2')");
    await menu("Firmalar", "19h-firmalar");
    await js("[...document.querySelectorAll('main [role=tab]')].find(b => b.textContent.includes('Marka kiti'))?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))");
    await bekle(1500);
    await goruntu("19h-marka-kiti");
    await goruntu("19h-marka-kiti");
    const b1 = await belgeUret({ sablonId: sb.id, personelIdler: [p0], pdf: true, ozluk: true }, belgeKlasoru);
    const b2 = await belgeUret({ sablonId: sb.id, personelIdler: sb.personel, pdf: false, ozluk: false }, belgeKlasoru);
    const ozluk = await js<number>(`window.api['ozluk:liste'](${p0}).then(l => l.length)`);
    rapor.faz9Belge = { sablon: sb.sayi, pdf: b1.dosyalar.map((y) => basename(y).endsWith(".pdf")), docx: b2.dosyalar.length,
      hatalar: [...b1.hatalar, ...b2.hatalar].length, ozluk, tamam: sb.sayi >= 5 && b1.dosyalar.length === 1 && !!b1.dosyalar[0]?.endsWith(".pdf")
        && b2.dosyalar.length === 2 && ozluk >= 1 };
    if (!(rapor.faz9Belge as { tamam?: boolean }).tamam) throw new Error("Faz 9 belge duman kontrolü tutmadı: " + JSON.stringify(rapor.faz9Belge) + " " + [...b1.hatalar, ...b2.hatalar].join(" | "));
    // Faz 10: Zirve karşılaştırması (sentetik Zirve Excel'i) + puantaj aktarımı (Eylül–Ekim, kilitsiz)
    rapor.faz10 = await js(`(async () => {
      const d = await window.api['zirve:oku'](${JSON.stringify(zirveYolu)});
      const once = await window.api['zirve:karsilastir'](2, d.anahtar, { bas: '2026-09', son: '2026-10', toleransKurus: 100 });
      const a = await window.api['zirve:puantajAktar'](2, d.anahtar, d.donemler);
      const sonra = await window.api['zirve:karsilastir'](2, d.anahtar, { bas: '2026-09', son: '2026-10', toleransKurus: 100 });
      const gun = sonra.ozet.find(o => o.alan === 'primGunu');
      const r = { donem: d.donemler, puantajli: d.puantajli, alan: once.ozet.length, eslesen: sonra.aylar.reduce((t, x) => t + x.eslesen, 0),
        aktarilan: a.aylar.reduce((t, x) => t + x.aktarilan, 0), yedek: !!a.yedek, gun: gun && gun.uyan + '/' + gun.toplam,
        satir: sonra.tablo.satirlar.length, nedenler: sonra.nedenler };
      localStorage.setItem('bordro.karsilastirma', JSON.stringify({ anahtar: d.anahtar, bas: '2026-09', son: '2026-10', tolerans: '100', filtre: 'TUMU' }));
      return { ...r, tamam: d.puantajli && r.eslesen >= 2 && r.aktarilan >= 2 && r.yedek && gun && gun.uyan === gun.toplam };
    })()`);
    if (!(rapor.faz10 as { tamam?: boolean })?.tamam) throw new Error("Faz 10 duman kontrolü tutmadı: " + JSON.stringify(rapor.faz10));
    await menu("Zirve Karşılaştırma", "19f-karsilastirma");
    rapor.karsilastirmaSatiri = await js("document.querySelectorAll('main .ag-row[row-index]').length");
    await menu("Belgeler", "19d-belgeler");
    rapor.belgelerEkrani = await js(`(() => { const m = document.querySelector('main')?.textContent ?? '';
      return ['Belge üret', 'Şablonlar', 'PDF araçları'].every(t => m.includes(t)); })()`);
    await js("[...document.querySelectorAll('main [role=tab]')].find(b => b.textContent.includes('Şablonlar'))?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))");
    await bekle(1200);
    rapor.sablonSatiri = await js("document.querySelectorAll('main .ag-row[row-index]').length");
    await goruntu("19e-belgeler-sablonlar");
    await menu("Aylık Bordro", "17-bordro-izinli");
    await menu("İzin & Avans", "18-izin-avans");

    // Puantaj (Faz 10a-1): sentetik ay sayfası -> önizleme (adla eşleşme) -> aktar -> yeniden aktarım çoğaltmaz -> tablo
    const pdksYolu = join(klasor, "18b-pdks-ornek.xlsx");
    await pdksOrnegiYaz(pdksYolu);
    rapor.puantaj = await js(`(async () => {
      const sube = (await window.api['kayit:liste']('sube', { firma_id: 2 }))[0].id;
      await window.api['kayit:ekle']('personel', { firma_id: 2, sube_id: sube, ad: 'Deneme', soyad: 'Puantaj', ise_giris: '2026-01-01' });
      const d = await window.api['pdks:oku'](${JSON.stringify(pdksYolu)});
      const o = await window.api['pdks:onizle'](2, d.anahtar);
      const e = Object.fromEntries(o.kisiler.map(k => [k.sicil, k.personelId]));
      const r = await window.api['pdks:uygula'](2, d.anahtar, e);
      const ikinci = await window.api['pdks:onizle'](2, d.anahtar);
      const ay = await window.api['puantaj:ay'](2, 2026, 11);
      const s = { gun: d.gunSayisi, oneri: o.kisiler.filter(k => k.kaynak === 'AD').length, yeni: r.yeni, yedek: !!r.yedek,
        ikinci: ikinci.yeni + ikinci.degisen, kisi: ay.kisiler.length, aktarim: (await window.api['pdks:aktarimlar'](2)).length };
      localStorage.removeItem('bordro.puantaj');
      return { ...s, tamam: s.gun === 90 && s.oneri === 1 && s.yeni === 90 && s.yedek && s.ikinci === 0 && s.kisi === 3 && s.aktarim === 1 };
    })()`);
    if (!(rapor.puantaj as { tamam?: boolean })?.tamam) throw new Error("Puantaj duman kontrolü tutmadı: " + JSON.stringify(rapor.puantaj));
    await menu("Puantaj", "18c-puantaj-shift");
    await js("document.querySelector('main .ag-row[row-index=\"0\"] [col-id=g4]')?.click()");
    await bekle(500);
    await goruntu("18d-puantaj-ayrinti");
    await goruntu("18d-puantaj-ayrinti");
    rapor.puantajEkran = await js("({ satir: document.querySelectorAll('main .ag-center-cols-container .ag-row').length, ayrinti: document.querySelector('[data-puantaj-ayrinti]')?.textContent })");
    for (const [ad, dosya] of [["Giriş-çıkış", "18e-puantaj-giris"], ["Gün kodu", "18f-puantaj-kod"]] as const) {
      await js(`[...document.querySelectorAll('main button')].find(b => b.textContent.trim() === ${JSON.stringify(ad)}).click()`);
      await bekle(700);
      await goruntu(dosya);
      await goruntu(dosya);
    }
    // Puantaj: istisna -> düzeltme; kırpma -> tek gün API'den, kalanı ekranda seçimle toplu (ham basım değişmez)
    rapor.puantajOnay = await js(`(async () => {
      const ay = () => window.api['puantaj:ay'](2, 2026, 11);
      const k = (await ay()).kisiler.find(x => x.gunler[16] && !x.gunler[16].cikis);
      const gun = n => ({ kisiId: k.kisiId, tarih: '2026-11-' + String(n).padStart(2, '0') });
      await window.api['puantaj:duzelt'](2, { ...gun(17), giris: '10:00', cikis: '18:30', kod: null, kaynak: 'TELEFON', bildiren: 'Deneme', aciklama: 'Çıkış basılmamış' });
      const tek = await window.api['puantaj:kirpmaKarar'](2, [gun(2)], 'ONAY');
      const s = (await ay()).kisiler.find(x => x.kisiId === k.kisiId);
      return { duzeltme: s.gunler[16].cikis, ham: s.gunler[16].duzeltme.ham.cikis, kirpma: s.gunler[1].kirpma, tek,
        tamam: s.gunler[16].cikis === '18:30' && s.gunler[16].duzeltme.ham.cikis === null && s.gunler[1].kirpma === 'ONAY' && tek === 1 };
    })()`);
    if (!(rapor.puantajOnay as { tamam?: boolean })?.tamam) throw new Error("Puantaj onay duman kontrolü tutmadı: " + JSON.stringify(rapor.puantajOnay));
    await menu("İzin & Avans", "18-izin-avans");
    await menu("Puantaj", "18g-puantaj-tablo");
    for (const [ad, dosya] of [["İstisnalar", "18h-puantaj-istisna"], ["Kırpma onayı", "18i-puantaj-kirpma"]] as const) {
      await js(`[...document.querySelectorAll('main button')].find(b => b.textContent.trim().startsWith(${JSON.stringify(ad)})).click()`);
      await bekle(2500);
      await goruntu(dosya);
      await goruntu(dosya);
    }
    // Ekranda: hepsi seçili gelir; bir satırın işareti kaldırılır, kalanlar toplu onaylanır
    await js(`[...document.querySelectorAll('main button')].find(b => b.textContent.trim().startsWith('Kırpma onayı')).click()`);
    await bekle(2500);
    const dugme = "[...document.querySelectorAll('main button')].find(b => b.textContent.trim().startsWith('Seçilenleri onayla'))";
    const once = await js(`${dugme}.textContent.trim()`);
    await js("document.querySelector('[data-puantaj-kirpma] .ag-row[row-index=\"0\"] input[type=checkbox]').click()");
    await bekle(800);
    const sonra = await js(`${dugme}.textContent.trim()`);
    await goruntu("18k-puantaj-secim");
    await goruntu("18k-puantaj-secim");
    await js(`${dugme}.click()`);
    await bekle(700);
    await goruntu("18l-puantaj-toplu-onay");
    await js("[...document.querySelectorAll('[role=dialog] button')].find(b => b.textContent.trim() === 'Onayla').click()");
    await bekle(3000);
    const kalan = await js(`window.api['puantaj:ay'](2, 2026, 11).then(a => a.kisiler.flatMap(k => k.gunler).filter(g => g && g.kirpma === 'ONAY').length)`);
    const sayi = (m: unknown) => Number(/\((\d+)\)/.exec(String(m))?.[1]);
    rapor.puantajToplu = { once, sonra, onayli: kalan, tamam: sayi(sonra) === sayi(once) - 1 && kalan === sayi(sonra) + 1 };
    if (!(rapor.puantajToplu as { tamam: boolean }).tamam) throw new Error("Toplu kırpma onayı tutmadı: " + JSON.stringify(rapor.puantajToplu));
    await js(`[...document.querySelectorAll('main button')].find(b => b.textContent.trim().startsWith('İstisnalar')).click()`);
    await bekle(2500);
    await js("document.querySelector('[data-puantaj-istisna] .ag-row [col-id]')?.click()");
    await bekle(700);
    await goruntu("18j-puantaj-duzeltme");
    await goruntu("18j-puantaj-duzeltme");
    rapor.puantajPencere = await js("!!document.querySelector('[data-puantaj-duzeltme]')");
    await js("[...document.querySelectorAll('[data-puantaj-duzeltme] button')].find(b => b.textContent.trim() === 'Vazgeç')?.click()");
    await js(`[...document.querySelectorAll('main button')].find(b => b.textContent.trim() === 'Tablo').click()`);
    await bekle(500);
    // Mesai Hesabı: eksiyi ekrandan depoya yaz; Ekim eksisi + Kasım artısı hazırlayıp ekrandan mahsup et
    const mesaiKisi = await js(`(async () => {
      const ay = await window.api['puantaj:ay'](2, 2026, 11);
      const k = ay.kisiler.find(x => x.personelId);
      await window.api['kayit:guncelle']('personel', k.personelId, { ucret_kurus: 4500000 });
      // Ayı eksiye çevir (kısa günler); eksik basımlı gün de tamamlanır
      for (let n = 1; n <= 20; n++) {
        await window.api['puantaj:duzelt'](2, { kisiId: k.kisiId, tarih: '2026-11-' + String(n).padStart(2, '0'), giris: '10:00', cikis: '15:00', kod: null, kaynak: 'YAZILI', bildiren: null, aciklama: 'Duman' });
      }
      return { kisiId: k.kisiId, personelId: k.personelId };
    })()`) as { kisiId: number; personelId: number };
    type M = { mesaiDk: number; mahsupDk: number; odenecekDk: number; tutarKurus: number; bakiyeDk: number; eksiDk: number; uyarilar: string[] };
    const mesaiSatiri = () => js(`window.api['mesai:ay'](2, 2026, 11).then(m => m.satirlar.find(x => x.personelId === ${mesaiKisi.personelId}))`) as Promise<M>;
    const dugmeTikla = async (kapsam: string, ad: string) => {
      await js(`[...document.querySelectorAll(${JSON.stringify(kapsam)})].find(b => b.textContent.trim().startsWith(${JSON.stringify(ad)})).click()`);
      await bekle(2500);
    };
    await dugmeTikla("nav button:not([aria-expanded])", "Mesai Hesabı");
    await dugmeTikla("main button", "Eksileri depoya yaz");
    await dugmeTikla("[role=dialog] button", "Yaz");
    const yazilan = await mesaiSatiri();
    await goruntu("18m-mesai-depo");
    await goruntu("18m-mesai-depo");
    await js(`(async () => {
      const duzelt = (tarih, giris, cikis) => window.api['puantaj:duzelt'](2, { kisiId: ${mesaiKisi.kisiId}, tarih, giris, cikis, kod: null, kaynak: 'YAZILI', bildiren: null, aciklama: 'Duman' });
      await duzelt('2026-10-01', '10:00', '15:00');
      for (let n = 1; n <= 20; n++) await duzelt('2026-11-' + String(n).padStart(2, '0'), '09:00', '21:00');
      await window.api['mesai:depoyaYaz'](2, 2026, 11);
      await window.api['mesai:depoyaYaz'](2, 2026, 10);
    })()`);
    await dugmeTikla("nav button:not([aria-expanded])", "Puantaj Tablosu");
    await dugmeTikla("nav button:not([aria-expanded])", "Mesai Hesabı");
    const onceMesai = await mesaiSatiri();
    await dugmeTikla("[data-mesai] button", "Mahsup");
    await goruntu("18n-mesai-mahsup");
    await goruntu("18n-mesai-mahsup");
    await dugmeTikla("[data-mesai-mahsup] button", "Kaydet");
    const sonraMesai = await mesaiSatiri();
    await goruntu("18o-mesai");
    await goruntu("18o-mesai");
    rapor.mesai = { yazilan, onceMesai, sonraMesai, tamam: yazilan.eksiDk > 0 && yazilan.bakiyeDk === yazilan.eksiDk
      && onceMesai.bakiyeDk === 210 && sonraMesai.mahsupDk === 210 && sonraMesai.odenecekDk === onceMesai.mesaiDk - 210
      && sonraMesai.bakiyeDk === 0 && sonraMesai.tutarKurus < onceMesai.tutarKurus };
    if (!(rapor.mesai as { tamam: boolean }).tamam) throw new Error("Mesai hesabı duman kontrolü tutmadı: " + JSON.stringify(rapor.mesai));
    await dugmeTikla("nav button:not([aria-expanded])", "Puantaj Tablosu");
    const asilPdksSecici = dialog.showOpenDialog;
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [pdksYolu] })) as typeof dialog.showOpenDialog;
    try {
      // Düğme sayfa çizilince gelir; sabit bekleme ara sıra yetmiyordu (en çok 10 sn bekle)
      const dugmeyiBekleTikla = async (metin: string) => {
        for (let i = 0; i < 40; i++) {
          if (await js<boolean>(`(() => { const b = [...document.querySelectorAll('main button')].find(b => b.textContent.includes(${JSON.stringify(metin)})); b?.click(); return !!b; })()`)) return;
          await bekle(250);
        }
        throw new Error(`Düğme bulunamadı: ${metin}`);
      };
      await dugmeyiBekleTikla("İçe aktar");
      await bekle(1200);
      await dugmeyiBekleTikla("Excel seç");
      await bekle(5000);
      await goruntu("18g-pdks-onizleme");
      await goruntu("18g-pdks-onizleme");
      rapor.pdksEkran = await js("document.querySelector('[data-pdks-ozet]')?.textContent");
    } finally {
      dialog.showOpenDialog = asilPdksSecici;
    }

    // Faz 10a-2 / 10c / 10d / 10e / 9b: yeni modüllerin IPC'si (firma 2, Kasım 2026) ve ekranları.
    // Arayüzde hata sınırı yok: çizimde hata olursa <main> boşalır; bu yüzden her ekranda içerik ve console.error toplanır.
    rapor.yeniModulApi = await js(`(async () => {
      const sonuc = {}, hatalar = [];
      const dene = async (ad, f) => { try { sonuc[ad] = await f(); } catch (e) { hatalar.push(ad + ': ' + String(e.message || e).replace(/^.*Error: /, '')); } };
      await dene('odeme', async () => { const o = await window.api['odeme:ay'](2, 2026, 11); return { satir: o.satirlar.length, kilitli: o.bordroKilitli }; });
      await dene('hukuk', async () => { const h = await window.api['hukuk:ozet'](2); return { icra: h.icralar.length, arabuluculuk: h.arabuluculuklar.length, sure: h.sureler.length }; });
      await dene('finansSenkron', () => window.api['finans:senkronize'](2, 2026, 11));
      await dene('finans', async () => { const f = await window.api['finans:ozet']({ firmaId: null }); return { planlanan: f.toplamPlanlananKurus, kalan: f.toplamKalanKurus }; });
      await dene('maasListesi', async () => { const m = await window.api['finans:maasListesi'](2, 2026, 11, 'TUMU'); return { kisi: m.odenecekKisi, durum: m.bordroDurum }; });
      await dene('tahakkuk', async () => { const t = await window.api['muhasebe:tahakkuk'](2, 2026, 11); return { satir: t.tahakkuk.length, kesinti: t.kesintiler.length }; });
      await dene('konsolide', async () => { const k = await window.api['muhasebe:konsolide'](null, 2026, 11); return { firma: k.firmalar.length }; });
      await dene('yillik', async () => { const y = await window.api['muhasebe:yillik'](null, 2026); return Object.keys(y).length; });
      await dene('reel', async () => { const r = await window.api['muhasebe:reel'](2, 2026, 11); return { satir: r.satirlar.length, kisi: r.toplam.kisiSayisi }; });
      const pid = (await window.api['kayit:liste']('personel', { firma_id: 2 }))[0]?.id;
      const istekler = {
        karsilastirma: { tur: 'karsilastirma', yil1: 2026, ay1: 10, yil2: 2026, ay2: 11 },
        turnover: { tur: 'turnover', bas: '2026-01', son: '2026-12', grup: 'AY' },
        karsilik: { tur: 'karsilik', tarih: '2026-11-30' },
        demografi: { tur: 'demografi', tarih: '2026-11-30' },
        tesvik: { tur: 'tesvik', bas: '2026-01', son: '2026-12', grup: 'KANUN' },
        kalem: { tur: 'kalem', bas: '2026-01', son: '2026-12', altTur: 'ODEME' },
        mesaiDevamsizlik: { tur: 'mesaiDevamsizlik', yil: 2026, basAy: 1, sonAy: 12 },
        karne: { tur: 'karne', personelId: pid, yil: 2026 },
      };
      for (const [ad, istek] of Object.entries(istekler)) {
        await dene('rapor.' + ad, async () => (await window.api['rapor:getir'](null, istek)).satirlar.length);
      }
      return { sonuc, hatalar };
    })()`);
    const yeniApi = rapor.yeniModulApi as { hatalar: string[] };
    if (yeniApi.hatalar.length) throw new Error("Yeni modül IPC duman kontrolü tutmadı: " + JSON.stringify(yeniApi.hatalar));
    await js("localStorage.setItem('bordro.calisma.firma', '2')");
    await js("location.reload()");
    await bekle(2500);
    await js(`(() => {
      window.__konsol = [];
      const asil = console.error.bind(console);
      console.error = (...a) => { window.__konsol.push(a.map(String).join(' ').slice(0, 300)); asil(...a); };
      window.addEventListener('error', (e) => window.__konsol.push('error: ' + e.message));
      window.addEventListener('unhandledrejection', (e) => window.__konsol.push('reject: ' + String(e.reason?.message || e.reason)));
    })()`);
    const ekranlar: Record<string, { metin: number; konsol: string[] }> = {};
    const ekranKontrol = async (ad: string, dosya: string) => {
      await bekle(1200);
      // capturePage ilk çağrıda bir önceki kareyi verebiliyor (yukarıdaki mesai adımlarında da iki kez alınır)
      await goruntu(dosya);
      await goruntu(dosya);
      const d = await js<{ metin: number; konsol: string[] }>(
        "(() => { const k = (window.__konsol || []).splice(0); return { metin: (document.querySelector('main')?.innerText || '').trim().length, konsol: k }; })()");
      ekranlar[ad] = d;
    };
    const ustMenu = async (ad: string) => {
      await js(`[...document.querySelectorAll('nav button:not([aria-expanded])')].find(b => b.textContent.trim() === ${JSON.stringify(ad)}).click()`);
      await bekle(1500);
    };
    const altMenu = async (ad: string) => {
      await js(`[...document.querySelectorAll('nav button:not([aria-expanded])')].reverse().find(b => b.textContent.trim() === ${JSON.stringify(ad)}).click()`);
      await bekle(1500);
    };
    await ustMenu("Aylık Bordro");
    await js("[...document.querySelectorAll('main button')].find(b => b.textContent.trim() === 'Ödeme takibi').click()");
    await ekranKontrol("odemeTakibi", "40-odeme-takibi");
    await altMenu("Mesai Hesabı");
    await js("[...document.querySelectorAll('main button')].find(b => b.textContent.includes(\"Excel'den işle\")).click()");
    await ekranKontrol("mesaiExcel", "41-mesai-excel");
    await js("document.querySelector('[role=dialog]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await bekle(500);
    // Taşeron Personel (uydurma veri): sekmeler gezilir, ekran görüntüleri alınır
    await js(`(async () => {
      const a = window.api;
      const tf = await a['kayit:ekle']('taseron_firma', { ad: 'Örnek Hizmet Ltd.', hizmet_turu: 'Temizlik' });
      const il = await a['kayit:ekle']('taseron_iliski', { firma_id: 1, taseron_firma_id: tf, hizmet: 'Temizlik', baslangic: '2026-01-01', aktif: 1 });
      const y1 = await a['kayit:ekle']('taseron_yer', { iliski_id: il, ad: 'Merkez Ofis', grup: 'A', aktif: 1 });
      const y2 = await a['kayit:ekle']('taseron_yer', { iliski_id: il, ad: 'Depo', grup: 'B', aktif: 1 });
      await a['taseron:surumKaydet']({ iliskiId: il, gecerliFrom: '2026-01-01', aciklama: 'Örnek fiyatlar', parametre: {
        hesapBirimi: 'GUN', fiyatlarKurus: { A: 150000, B: 130000 }, mesai: { acik: true, esikCikis: '18:00', saatUcretiKurus: 18750, yuvarlama: 'TAM' },
        haftaSonuCarpan: 1, kdvOrani: 20, tevkifat: { pay: 9, payda: 10 } } });
      const kisiler = [];
      for (const ad of ['Personel A', 'Personel B', 'Personel C', 'Personel D', 'Personel E'])
        kisiler.push(await a['taseron:personelKaydet']({ taseronFirmaId: tf, adSoyad: ad }));
      const gunler = [];
      for (const [ay, bas, bit] of [['2026-11', 16, 30], ['2026-12', 1, 31]]) for (let g = bas; g <= bit; g++) gunler.push(ay + '-' + String(g).padStart(2, '0'));
      for (const t of gunler) {
        if ([0, 6].includes(new Date(t + 'T12:00:00Z').getUTCDay())) continue;
        for (let i = 0; i < kisiler.length; i++) {
          await a['kayit:ekle']('taseron_puantaj', { iliski_id: il, personel_id: kisiler[i], yer_id: i < 3 ? y1 : y2, tarih: t,
            giris: '08:00', cikis: i === 0 ? '20:00' : '18:00', mesai_saat: i === 0 ? 2 : 0, kaynak: 'ELLE' });
        }
      }
    })()`);
    await js("localStorage.setItem('bordro.calisma.firma', '1'); location.reload()");
    await bekle(2500);
    await ustMenu("Personel");
    await altMenu("Taşeron Personel");
    await ekranKontrol("taseronGenel", "50-taseron-genel");
    for (const [ad, dosya] of [["Taşeronlar", "51-taseron-taseronlar"], ["Sözleşme & Hesap", "52-taseron-sozlesme"], ["Puantaj", "53-taseron-puantaj"], ["Fatura", "54-taseron-fatura"], ["SGK Mutabakat", "55-taseron-sgk"]] as const) {
      await js(`(() => { const b = [...document.querySelectorAll('main [role=tab]')].find(x => x.textContent.trim() === ${JSON.stringify(ad)}); b.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, ctrlKey: false })); b.focus(); b.click(); })()`);
      await ekranKontrol("taseron" + ad, dosya);
    }
    await ustMenu("Hukuk İşleri");
    await ekranKontrol("hukuk", "42-hukuk");
    await ustMenu("Finans");
    await ekranKontrol("finans", "43-finans");
    await altMenu("Maaş Listesi");
    await ekranKontrol("maasListesi", "44-maas-listesi");
    await altMenu("Tahakkuk & Kesintiler");
    await ekranKontrol("tahakkuk", "45-tahakkuk");
    await altMenu("Konsolide Maliyet");
    await ekranKontrol("konsolide", "46-konsolide");
    await altMenu("Mağaza Reel Maliyet");
    await ekranKontrol("reelMaliyet", "47-reel-maliyet");
    await ustMenu("Rapor Merkezi");
    const raporlar = await js<string[]>("[...document.querySelectorAll('main aside button')].map(b => b.textContent.trim())");
    for (const [i, etiket] of raporlar.entries()) {
      await js(`[...document.querySelectorAll('main aside button')].find(b => b.textContent.trim() === ${JSON.stringify(etiket)}).click()`);
      await ekranKontrol(`rapor:${etiket}`, `48-rapor-${String(i + 1).padStart(2, "0")}`);
    }
    rapor.yeniEkranlar = ekranlar;
    const bos = Object.entries(ekranlar).filter(([, d]) => d.metin < 20).map(([ad]) => ad);
    if (bos.length || raporlar.length < 15) throw new Error(`Yeni ekran duman kontrolü tutmadı: boş ${JSON.stringify(bos)}, rapor ${raporlar.length}`);

    // Database bölümü: şema, salt okunur sorgu (yazma reddi), şablon kaydı; ağaçtan tablo / diyagram / şablon ekranları
    rapor.database = await js(`(async () => {
      const sema = await window.api['db:sema']();
      const firma = sema.tablolar.find(t => t.ad === 'firma');
      const sorgu = await window.api['db:sorgu']('SELECT COUNT(*) AS n FROM v_personel WHERE firma_id = :f', { f: '2' });
      const yazma = await window.api['db:sorgu']('DELETE FROM firma').then(() => 'HATA: kabul edildi', e => String(e.message).replace(/^.*Error: /, ''));
      const id = await window.api['kayit:ekle']('sorgu_sablonu', { klasor: 'Duman', ad: 'Firma 2 personel', sql: 'SELECT * FROM v_personel WHERE firma_id = :f' });
      return { surum: sema.surum, tablo: sema.tablolar.filter(t => t.tur === 'TABLO').length, gorunum: sema.tablolar.filter(t => t.tur === 'GÖRÜNÜM').length,
        firmaSatir: firma.satirSayisi, personel2: sorgu.satirlar[0][0], yazma, sablonId: id };
    })()`);
    const db = rapor.database as { yazma?: string; personel2?: number };
    if (!db.yazma?.includes("yalnız okuma") || !db.personel2) throw new Error("Database duman kontrolü tutmadı: " + JSON.stringify(db));
    const agac = async (etiket: string, dosya?: string) => {
      await js(`[...document.querySelectorAll('[role=treeitem]')].find(d => d.textContent.startsWith(${JSON.stringify(etiket)}) || d.title === ${JSON.stringify(etiket)}).click()`);
      await bekle(dosya ? 1200 : 300);
      if (dosya) await goruntu(dosya);
    };
    await js("void (document.querySelector('[role=treeitem]') || [...document.querySelectorAll('aside button')].find(b => b.textContent.trim() === 'Database').click())");
    await bekle(800);
    await agac("Tablolar");
    await agac("personel", "19-db-tablo");
    await agac("İlişki diyagramı", "20-db-diyagram");
    await js("document.querySelector('aside button[title=Yenile]').click()");
    await bekle(800);
    await agac("Sorgu şablonları");
    await agac("Duman");
    await agac("Firma 2 personel");
    await js("document.querySelector('#p-f') && (() => { const i = document.querySelector('#p-f'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, '2'); i.dispatchEvent(new Event('input', { bubbles: true })); })()");
    await bekle(200);
    await js("[...document.querySelectorAll('main button')].find(b => b.textContent.includes('Çalıştır')).click()");
    await bekle(1200);
    rapor.databaseSorguSatiri = await js("document.querySelectorAll('main .ag-row[row-index]').length");
    await goruntu("21-db-sorgu");
    // Faz 10 (2. kısım): yeniden işe giriş (istihdam geçmişi), veri kontrolü, günlük, yedekten geri yükleme
    rapor.faz10b = await js(`(async () => {
      const id = await window.api['kayit:ekle']('personel', { firma_id: 1, sube_id: 1, ad: 'Dönem', soyad: 'Deneme', ise_giris: '2026-01-10',
        isten_cikis: '2026-03-20', cikis_nedeni: '04', ucret_kurus: 3000000 });
      await window.api['personel:yenidenGiris'](id, '2026-06-15');
      const bul = async (ay) => (await window.api['bordro:getir'](1, 2026, ay)).satirlar.find(s => s.personelId === id);
      const mart = await bul(3), nisan = await bul(4), haziran = await bul(6);
      const gecmis = await window.api['kayit:liste']('istihdam_gecmisi', { personel_id: id });
      const kontrol = await window.api['uygulama:veriKontrol']();
      const gunluk = await window.api['uygulama:gunluk'](200);
      const r = { mart: mart && [mart.istenCikis, mart.cikisNedeni, mart.puantaj.primGunu], nisan: !!nisan, haziran: haziran && haziran.puantaj.primGunu,
        gecmis: gecmis.length, hata: kontrol.filter(k => k.seviye === 'HATA' && k.adet > 0).map(k => k.kod),
        uyari: kontrol.filter(k => k.seviye === 'UYARI' && k.adet > 0).map(k => k.kod + ':' + k.adet), gunlukSatir: gunluk.satirlar.length };
      return { ...r, tamam: r.mart?.[0] === '2026-03-20' && r.mart?.[1] === '04' && r.mart?.[2] === 20 && !r.nisan && r.haziran === 16
        && r.gecmis === 1 && r.hata.length === 0 && r.gunlukSatir > 0 };
    })()`);
    if (!(rapor.faz10b as { tamam?: boolean })?.tamam) throw new Error("Faz 10b duman kontrolü tutmadı: " + JSON.stringify(rapor.faz10b));
    const yedekler = await js<Array<{ dosya: string }>>("window.api['uygulama:yedekler']()");
    const hedefYedek = yedekler[0]!.dosya;
    const onceSayi = await js<number>("window.api['kayit:liste']('personel', {}).then(l => l.length)");
    await js(`window.api['uygulama:geriYukle'](${JSON.stringify(hedefYedek)}).then(() => 'ok')`);
    await bekle(4000);
    const sonraSayi = await js<number>("window.api['kayit:liste']('personel', {}).then(l => l.length)");
    rapor.geriYukleme = { yedek: basename(hedefYedek), onceSayi, sonraSayi, yeniYedek: (await js<unknown[]>("window.api['uygulama:yedekler']()")).length };
    if (!(sonraSayi < onceSayi)) throw new Error("Geri yükleme duman kontrolü tutmadı: " + JSON.stringify(rapor.geriYukleme));
    await menu("Ayarlar", "22-ayarlar");
    rapor.goruntuHatalari = goruntuHatalari;
    rapor.konsolHatasi = false;
    rapor.tamam = true;
  } catch (e) {
    rapor.hata = String(e);
    rapor.tamam = false;
  }
  writeFileSync(join(klasor, "rapor.json"), JSON.stringify(rapor, null, 2));
  log.info("duman testi bitti", rapor.tamam);
  app.quit();
}

/** Zirve bordro Excel biçiminde 2 kişilik sentetik dosya (Eylül-Ekim 2026). */
/** Excel Aktarım örneği: farklı başlık adları ve bozuk hücreler (TC'ler sentetik). */
async function iceOrnegiYaz(yol: string, subeKodu: string): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Liste");
  ws.addRow(["Kimlik", "Adı", "Soyadı", "Giriş Tarihi", "Net Maaş", "Doğum Tarihi", "Şube"]);
  ws.addRow(["10000000214", "Deneme", "Bir", new Date(Date.UTC(2026, 10, 2)), 31000, "01.05.1990", subeKodu]);
  ws.addRow(["10000000382", "Deneme", "İki", "15.11.2026", "33.500,00", "bilinmiyor", subeKodu]);
  ws.addRow(["10000000450", "Deneme", "Üç", "yarın", "otuz bin", null, subeKodu]);
  ws.addRow(["123", "Deneme", "Dört", "01.11.2026", 30000, null, subeKodu]);
  await wb.xlsx.writeFile(yol);
}

/** Sentetik ay sayfası: 3 kişi, Kasım 2026; Pazar Hİ, bir izin, bir eksik basım, uzun ve kısa gün. */
async function pdksOrnegiYaz(yol: string): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("KASIM");
  ws.addRow(["2026 KASIM PUANTAJ"]);
  const bas = ["Sicil No", "Lokasyon", "Görevi", "Adı-Soyadı"];
  for (let g = 1; g <= 30; g++) bas.push(`GİRİŞ${g}`, `ÇIKIŞ${g}`, `MAĞAZA${g}`, `TARİH${g}`);
  ws.addRow(bas);
  const kisiler = [[901, "Deneme Bir"], [902, "Deneme Puantaj"], [903, "Deneme Vardiya"]] as const;
  kisiler.forEach(([sicil, ad], i) => {
    const r: unknown[] = [sicil, i === 2 ? "Örnek Depo" : "Örnek Mağaza", "Satış", ad];
    for (let g = 1; g <= 30; g++) {
      const gun = new Date(Date.UTC(2026, 10, g));
      let giris = "10:00", cikis = g % 4 === 0 ? "22:00" : "18:30";
      if (gun.getUTCDay() === i) giris = cikis = "Hİ";
      else if (i === 1 && (g === 10 || g === 11)) giris = cikis = "Yİ";
      else if (i === 2 && g === 5) giris = cikis = "R";
      else if (g === 17 + i) cikis = "?";
      else if (i === 0 && g === 20) cikis = "12:30";
      r.push(giris, cikis, "Örnek Mağaza", gun);
    }
    ws.addRow(r);
  });
  await wb.xlsx.writeFile(yol);
}

async function zirveOrnegiYaz(yol: string): Promise<void> {
  const sutunlar = ["Dönem", "Adı Soyadı", "Tc Kimlik No", "İşe Giriş Tar.", "İşten Çık.Tar.", "Cinsiyeti", "Personel Grubu", "Ücret",
    "Ücret Ş.", "Tahak.Şekli", "Kanun No", "Şube Kodu", "Departman (grup)", "Devir V.Matrahı", "A.Ü. Devir V.Matrahı",
    "Gelir Ver.Matrahı", "Sigorta Matrahı", "İşv.Sgk İstis.", "A.Ü. Ver. İstis.", "Vergi İnd.", "Personelin Ücreti",
    "Prim Günü", "1.Fzl.M.(s)", "2.Fzl.M.(s)", "Net Ücret"];
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Bordro");
  ws.addRow(sutunlar);
  const satir = (ay: number, ad: string, tc: string, devir: number, matrah: number, au: number, sube: number) =>
    ws.addRow([new Date(Date.UTC(2026, ay - 1, 1)), ad, Number(tc), new Date(Date.UTC(2024, 2, 1)), null, "ERKEK", "NORMAL", 28076,
      "AYLIK", "NET", 5510, sube, "DEPO", devir, au, matrah, 40000, 2000, 100, 0, "Diğer", 30, 0, 0, 28076]);
  satir(9, "Deneme Bir", "10000000146", 400000, 34000.5, 224604, 1);
  satir(10, "Deneme Bir", "10000000146", 434000.5, 34777.29, 252679.5, 1);
  satir(10, "Örnek İki", "10000000078", 0, 30000, 0, 9);
  await wb.xlsx.writeFile(yol);
}

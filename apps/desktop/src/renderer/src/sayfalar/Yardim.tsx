/** Yardım ve Kılavuz: "Otomasyon" ve "Terminal" bölümleri dolu; diğer başlıklar sonra doldurulacak. */
import { useState } from "react";
import { cn } from "@/lib/utils";
import { KOMUTLAR, PLANLI } from "@/lib/terminal";
import OtomasyonYardim from "./yardim/OtomasyonYardim";

const BASLIKLAR = [
  "Başlangıç", "Firmalar ve şubeler", "Personel ve özlük", "Puantaj ve mesai", "Aylık bordro", "İzin ve avans",
  "İşten çıkış", "Beyannameler", "Raporlar", "Belgeler", "Excel ve Zirve aktarımı", "Finans ve hukuk", "Muhasebe ve maliyet",
  "Maaş Çalışmaları", "Otomasyon", "Database", "Terminal", "Ayarlar ve yedekleme", "Sık sorulanlar",
] as const;

const HAZIR_BASLIKLAR = new Set<(typeof BASLIKLAR)[number]>(["Otomasyon", "Terminal"]);

const Kod = ({ children }: { children: string }) => <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[12px]">{children}</code>;
const Blok = ({ children }: { children: string }) => <pre className="overflow-auto rounded-md border bg-card p-3 font-mono text-[12px] leading-relaxed">{children}</pre>;
const H = ({ children }: { children: string }) => <h3 className="mt-6 mb-2 text-base font-semibold">{children}</h3>;

function TerminalBolumu() {
  const gruplar = [...new Set(KOMUTLAR.map((k) => k.grup))];
  return (
    <div className="space-y-3 text-sm leading-relaxed">
      <p>Terminal, uygulamanın altında açılan bir komut satırıdır. Arayüzdeki işlemlerin çoğunu klavyeyle ve hızlıca yapmanızı sağlar. Terminal arayüzle <b>aynı veri katmanını</b> kullanır: yazma işlemleri denetim izine düşer, bordro hesabını yalnız motor yapar.</p>
      <H>Açma ve kapama</H>
      <ul className="list-disc space-y-1 pl-5">
        <li><Kod>Ctrl</Kod> + <Kod>`</Kod> ile açılır ve kapanır. Sol alttaki “Terminal” düğmesi de aynı işi yapar.</li>
        <li>Panelin üst kenarından sürükleyerek yüksekliği ayarlanır.</li>
        <li>Üst çubuktaki firma seçimi terminalde de geçerlidir (satır başındaki rozet). <Kod>firma sec A</Kod> ile terminalden de değiştirilir.</li>
      </ul>
      <H>Sekmeler</H>
      <ul className="list-disc space-y-1 pl-5">
        <li><b>Terminal:</b> komut satırı. Çıktılar renkli: yeşil başarı, sarı uyarı, gri bilgi.</li>
        <li><b>SQL (salt okunur):</b> veritabanında yalnız <Kod>SELECT</Kod> çalıştırır. Tek ifade, en çok 500 satır. <Kod>Ctrl</Kod> + <Kod>Enter</Kod> çalıştırır. Tablo ve sütun önerileri gerçek şemadan gelir.</li>
        <li><b>Python:</b> kısa betikleri Python işçisinde çalıştırır. Veritabanına yazmaz.</li>
        <li><b>Çıktı:</b> bu oturumdaki işlemlerin zaman damgalı kaydı. Kalıcı kayıt için <Kod>denetim</Kod> komutuna bakın.</li>
      </ul>
      <H>Komut yazımı</H>
      <p>Komutlar küçük harfle ve Türkçe karaktersiz yazılır: <Kod>bordro hesapla 2026-12 --firma A</Kod>. Yapı: <Kod>grup alt-komut [konum] [--parametre değer]</Kod>.</p>
      <ul className="list-disc space-y-1 pl-5">
        <li><b>Dönem</b> her zaman <Kod>yyyy-aa</Kod> biçimindedir (örn. <Kod>2026-12</Kod>). Verilmezse bu ay alınır.</li>
        <li><b>Boşluk içeren değerler</b> tırnak içine alınır: <Kod>{"personel ara 'Personel A'"}</Kod>.</li>
        <li><b>Personel</b> sicil no, bordro no veya ad ile bulunur. TC numarası ekranda hep maskelidir (son 4 hane).</li>
        <li>Önceki komutu getirmek için <Kod>↑</Kod>, ekranı temizlemek için <Kod>temizle</Kod>.</li>
      </ul>
      <H>Öneri (intellisense)</H>
      <p>Yazmaya başlayınca komut, alt komut, dönem ve parametre önerileri açılır. Boş satırda öneri açılmaz.</p>
      <ul className="list-disc space-y-1 pl-5">
        <li><Kod>Tab</Kod> seçili öneriyi tamamlar, <Kod>↑</Kod>/<Kod>↓</Kod> seçer, <Kod>Esc</Kod> listeyi kapatır.</li>
        <li><Kod>--firma</Kod> için firma kodları, <Kod>--sube</Kod> için seçili firmanın şubeleri gerçek veriden gelir.</li>
        <li>Her önerinin yanında türü yazar: komut, alt komut, dönem, parametre, değer. “Planlı” etiketli komutlar henüz bağlı değildir.</li>
      </ul>
      <H>Çıktı alma</H>
      <ul className="list-disc space-y-1 pl-5">
        <li>Rapor komutlarına <Kod>--pdf</Kod> ve <Kod>--excel</Kod> eklenirse Raporlar ekranıyla <b>aynı</b> (antetli PDF, formüllü Excel) dosya üretilir; kayıt penceresi açılır.</li>
        <li>Okuma ve hesap komutlarının sonuna <Kod>--termoutfile</Kod> eklenirse ekrandaki çıktı <b>terminal görünümünde</b> (koyu zemin, monospace, renkli satırlar) PDF olur. Yazma komutlarında kullanılmaz. Varsayılan: yatay A4, uygulamanın açık/koyu moduna uygun zemin. Seçenekler: <Kod>dikey</Kod>, <Kod>light</Kod> (açık zemin, yazıcı dostu), <Kod>dark</Kod> — örn. <Kod>personel listele --termoutfile dikey light</Kod>.</li>
      </ul>
      <H>Güvenlik: okuma, hesap, yazma</H>
      <ul className="list-disc space-y-1 pl-5">
        <li><b>Okuma:</b> hiçbir şey değiştirmez (listeleme, arama, sorgu).</li>
        <li><b>Hesap:</b> motorla hesaplar ve gösterir ama yazmaz (örn. <Kod>bordro hesapla</Kod>).</li>
        <li><b>Yazma:</b> veriyi değiştirir. Etkisi büyük olanlar (örn. <Kod>bordro kilitle</Kod>) önce <b>Onayla / Vazgeç</b> kartı gösterir; onaylanınca ana süreç işlemi yapar ve <b>denetim izine</b> yazar. Kilit, sıra ve ödeme takibi kuralları arayüzdekiyle aynıdır.</li>
        <li>Mesai Hesabı ve Prim gibi modüllerin sonuçları <b>öneridir</b>; bordroya yalnız onayla işlenir.</li>
        <li>SQL sekmesi ayrı, salt okunur bir bağlantıdır; tek ifade ve satır sınırı vardır.</li>
      </ul>
      <H>Örnek oturum</H>
      <Blok>{`❯ firma sec A
✓ Çalışılan firma: A — Örnek Firma A.Ş.
❯ durum
Örnek Firma A.Ş. · 2026-12
  durum: TASLAK   çalışan: 12   kayıtlı puantaj: 12 ...
❯ bordro hesapla 2026-12
  personel: 12   brüt: ...   net: ...
✓ Hesaplandı. Hiçbir kayıt yazılmadı.
❯ bordro kilitle 2026-12
“bordro kilitle 2026-12” yazma komutu — onaylıyor musun?  [Onayla] [Vazgeç]`}</Blok>
      <p className="text-xs text-muted-foreground">(Örnekteki tutarlar yer tutucudur; gerçek çıktı seçili firmanın verisini gösterir.)</p>
      <H>Çalışan komutlar</H>
      {gruplar.map((g) => (
        <div key={g} className="mb-3">
          <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{g}</div>
          <div className="overflow-auto rounded-md border">
            <table className="w-full border-collapse text-xs">
              <thead><tr className="border-b bg-muted/40 text-left"><th className="p-2">Komut</th><th className="p-2">Parametreler</th><th className="p-2">Ne yapar</th><th className="p-2">Tür</th><th className="p-2">Onay</th></tr></thead>
              <tbody>
                {KOMUTLAR.filter((k) => k.grup === g).map((k) => (
                  <tr key={k.ad} className="border-b border-dotted align-top">
                    <td className="p-2 font-mono">{k.ad}</td><td className="p-2 font-mono text-muted-foreground">{k.parametre}</td>
                    <td className="p-2">{k.aciklama}<div className="font-mono text-[11px] text-muted-foreground">{k.ornek}</div></td>
                    <td className="p-2">{k.tur}</td><td className="p-2">{k.onay ? "Evet" : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
      <H>Planlı komutlar</H>
      <p>Aşağıdakiler önerilerde “planlı” olarak görünür; yazılınca henüz bağlı olmadığını söyler. Parametreleri ve kararları proje tablosunda (Terminal komut listesi) tutulur.</p>
      <div className="flex flex-wrap gap-1">{PLANLI.map((p) => <span key={p} className="rounded-full border px-2 py-0.5 font-mono text-[11px] text-muted-foreground">{p}</span>)}</div>
      <H>SQL ipuçları</H>
      <Blok>{`SELECT sube_id, COUNT(*) AS personel FROM personel GROUP BY sube_id;
SELECT * FROM v_bordro WHERE donem = '2026-12' LIMIT 20;`}</Blok>
      <p>Tablo ve görünüm adlarını (<Kod>v_personel</Kod>, <Kod>v_bordro</Kod> gibi) yazarken öneri listesi gösterir; tam şema sol menüdeki <b>Database</b> bölümünde. Para tutarları veritabanında <b>kuruş</b> olarak saklanır (100'e bölün).</p>
      <H>Kısayollar</H>
      <ul className="list-disc space-y-1 pl-5">
        <li><Kod>Ctrl</Kod> + <Kod>`</Kod> terminali aç/kapa · <Kod>Ctrl</Kod> + <Kod>K</Kod> genel arama</li>
        <li><Kod>Tab</Kod> tamamla · <Kod>↑</Kod> önceki komut · <Kod>Ctrl</Kod> + <Kod>Enter</Kod> SQL çalıştır</li>
      </ul>
    </div>
  );
}

export default function Yardim() {
  const [aktif, setAktif] = useState<(typeof BASLIKLAR)[number]>("Terminal");
  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      <nav aria-label="Yardım konuları" className="flex w-full shrink-0 gap-1 overflow-x-auto border-b p-2 md:block md:w-60 md:overflow-y-auto md:border-r md:border-b-0 md:p-3">
        <div className="mb-2 hidden px-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground md:block">Yardım ve Kılavuz</div>
        {BASLIKLAR.map((b) => (
          <button key={b} type="button" aria-current={aktif === b ? "page" : undefined} onClick={() => setAktif(b)} className={cn("flex shrink-0 items-center justify-between gap-1.5 rounded-md px-2.5 py-1.5 text-left text-sm whitespace-nowrap md:w-full md:whitespace-normal", aktif === b ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-accent/60")}>
            {b}{!HAZIR_BASLIKLAR.has(b) && <span className="hidden text-[10px] opacity-60 md:inline">yakında</span>}
          </button>
        ))}
      </nav>
      <div className="min-w-0 flex-1 overflow-auto p-6">
        <div className={cn("mx-auto", aktif === "Otomasyon" ? "max-w-5xl" : "max-w-4xl")}>
          <h2 className="mb-4 text-xl font-semibold">{aktif}</h2>
          {aktif === "Otomasyon" ? (
            <OtomasyonYardim />
          ) : aktif === "Terminal" ? (
            <TerminalBolumu />
          ) : (
            <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">Bu bölüm daha sonra doldurulacak.</div>
          )}
        </div>
      </div>
    </div>
  );
}

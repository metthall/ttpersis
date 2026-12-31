/** Yönetim > Yardım > Otomasyon: `@bordro/db/akis` kataloğundan canlı beslenen ayrıntılı kullanım kılavuzu. */
import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  ArrowRight, BookOpen, Clock, ExternalLink, FunctionSquare, GitBranch, Info,
  Layers, Lock, Plug2, Search, ShieldCheck, Sparkles, X,
} from "lucide-react";
import {
  AKIS_FONKSIYONLARI, AKIS_SABLONLARI, BAGLANTI_ISLEMLERI, BAGLANTI_OLAYLARI, BAGLANTI_TURLERI,
  DUGUMLER, dugumTanimi, GRUPLAR, KOSUL_OPLARI, mcpMi, MODULLER, OLAYLAR, PERSONEL_ALANLARI,
  TARIH_KONULARI, type Alan, type AlanTipi, type AyarAlani, type AyarTipi,
  type BaglantiTuru, type DugumTanimi, type GrupKodu, type KosulOp, type ModulKodu,
} from "@bordro/db/akis";
import { Secim } from "@/components/Secim";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { GRUP_RENGI, SimgeKutusu } from "../otomasyon/ortak";

type Sekme = "genel" | "dugumler" | "olaylar" | "formuller" | "baglantilar" | "ornekler";

const ALAN_TIPI_ETIKET: Record<AlanTipi, string> = {
  sayi: "Sayı", para: "Para (TL)", metin: "Metin", tarih: "Tarih (YYYY-AA-GG)", evet: "Evet / Hayır",
};

const AYAR_TIPI_ETIKET: Record<AyarTipi, string> = {
  metin: "Metin", uzun: "Uzun metin", sayi: "Sayı", saat: "Saat (SS:DD)", evet: "Anahtar (Evet/Hayır)",
  secim: "Seçim listesi", firma: "Firma seçimi", donem: "Dönem / Ay", kosullar: "Koşul kuralları",
  dallar: "Çoklu dal tanımları", alan: "Alan seçici", alanListe: "Birden çok alan", formuller: "Formül listesi",
  toplamlar: "Özet / toplam hesabı", girdiler: "Bilgi alanları", secenekler: "Seçenek listesi",
  gunler: "Haftanın günleri", akis: "Akış seçici", sablon: "Word belge şablonu", calismaAlani: "Çalışma alanı",
  kanal: "İleti kanalı", kullanici: "Kullanıcı", sorgu: "Veri Modeli sorgusu", olay: "Program olayı",
  konu: "Yaklaşan tarih konusu", agent: "AI Agent", model: "Yapay zekâ modeli", baglanti: "Dış bağlantı",
  baglantiAraci: "MCP / Craft aracı", sohbet: "Telegram sohbeti",
};

const GRUP_SIRASI: GrupKodu[] = ["tetik", "mantik", "donustur", "veri", "ai", "insan", "eylem"];

const GRUP_ACIKLAMASI: Record<GrupKodu, string> = {
  tetik: "Her akış tek bir tetikleyici ile başlar. Zaman, program olayı, yaklaşan tarih, elle çalıştırma veya başka akışın hatası akışı başlatabilir.",
  mantik: "Kayıtları koşullara göre yönlendirir, süzer, dalları birleştirir, belirli süre/tarihe kadar bekletir veya başka akışı çağırır.",
  donustur: "Gelen kayıt listesini formülle zenginleştirir, gruplar, sıralar, tekilleştirir, metin listesine ya da PNG/PDF grafik rapora çevirir.",
  veri: "Program modüllerinden veya bağlı dış servislerden kayıt getirir. Akış sahibinin okuma izinleriyle çalışır; kayıt bulunmazsa “Kayıt yoksa” çıkışından gider.",
  ai: "Akış sahibinin modeli ve yetkisiyle özetleme, yorumlama, bilgi ayıklama, sınıflandırma veya agent görevi yürütür. Hesaplama için AI yerine “Alan hesapla” kullanın.",
  insan: "Akışı duraklatıp Onay kutusuna soru veya onay kartı düşürür. Yanıtlayan kullanıcının otomasyon.onayla izni olmalıdır.",
  eylem: "Kayıt oluşturma, bildirim, belge, e-posta veya dış servise yazma adımları. Bazı adımlar her zaman onaya düşer; diğerlerinde “Önce bana sor” açılabilir.",
};

const PRATIK_IPUCU: Record<string, string> = {
  zaman: "Örnek: Her ayın 28'i 09:00'da (tatile denk gelirse sonraki iş günü) ay sonu kontrolünü başlatmak için idealdir.",
  olay: "İşten çıkış, ay kilidi, SGK raporu veya gelen e-posta gibi olaylar gerçekleştiğinde çalışır. “İzlenen” olaylar yarım dakika–iki dakika içinde yakalanır.",
  yaklasan: "Seçilen tarihe tam belirttiğiniz gün sayısı kala bir kez tetiklenir (ör. icra cevap süresine 3 gün kala, doğum gününde 0 gün kala).",
  elle: "Hem elle “Şimdi çalıştır” düğmesiyle hem de başka akıştan “Başka akışı çalıştır” adımıyla çağrılır. Girdi alanları tanımlarsanız çalıştırırken sorulur.",
  hata: "Kendi akışlarınızdan biri (veya seçtiğiniz tek bir akış) HATA ile durduğunda görev ya da uyarı açarak sessiz arızaları önler.",
  kosul: "Kayıt bazlı çalışır: her kayıt Evet ya da Hayır çıkışına gider. Sadece uyanları tutup devam etmek için “Süz” daha sadedir.",
  dal: "Sıra önemlidir: her kayıt, koşulu sağlayan İLK dala gider. Çıkışlar tanımladığınız dallardan otomatik oluşur.",
  birlestir: "Örneğin iki farklı veri kontrol kolunu tek “Listeye çevir” ve tek “Görev aç” adımında toplamak için kullanılır.",
  bekle: "Deneme modunda bekleme atlanır. Gerçek çalışmada süre dolana kadar kayıtlar “BEKLİYOR” durumunda veritabanında saklanır.",
  altAkis: "Ortak kontrol/bildirim akışlarını tekrar çizmemek için kullanın. Zincir en çok 8 akış olabilir; döngü engellenir.",
  hesapla: "Ondalık hassas (Decimal) hesap yapar; formül dili Veri Modeli ile aynıdır. Boş değer riskinde BOŞSA({alan}; 0), sıfıra bölmede BÖL(a; b; 0) kullanın.",
  ozetle: "Grup alanlarını boş bırakırsanız bütün kayıtlar tek özet satıra iner (ör. toplam ödeme tutarı). Sonraki adımda {genelToplam:TL} gibi kullanabilirsiniz.",
  liste: "Çok satırlı uyarı, görev açıklaması veya e-posta gövdesi hazırlarken tek metin üretir. Satır şablonunda {adSoyad}, {net:TL} gibi yer tutucular çalışır.",
  grafikRapor: "11 grafik türü ve Koyu neon / Açık baskı temasıyla PNG veya PDF üretir. Çıkan {raporId} alanını Gmail eki, Telegram veya Klasöre dosya yaz adımına verin.",
  agent: "Persis AI > Agentlar altındaki bir agentı kendi araçlarıyla çalıştırır. Agentın yapabileceği işler kendi serbestlik ayarına tabidir. “Her kayıt için ayrı” en çok 200 kayıt işler.",
  modeleSor: "Özet, yorum ve metinden bilgi ayıklama için uygundur. “Yanıttan ayrılacak bilgiler” tanımlarsanız sonuç sonraki adımlarda ayrı alan olur.",
  siniflandir: "Örneğin gelen e-posta veya açıklamaları “Acil / Normal / Bilgi” gibi dallara ayırır; her sınıf kendi çıkışından ilerler.",
  onay: "Üç sabit çıkış vardır: Onaylandı, Reddedildi, Süre doldu. Süre gün alanı boş bırakılırsa yanıt gelene kadar bekler.",
  sor: "Karar dalı oluşturmak için idealdir (ör. “Devam / Devam etmeyecek”). Seçenek sırasına göre her seçenek ayrı çıkış olur.",
  bordroKalemi: "Bordroya doğrudan yazmaz! Onaylandığında Aylık Bordro üst şeridine (“Modüllerden gelen tutarlar…”) düşer; İncele ile oradan ayrıca onaylanır.",
  eposta: "Her zaman onay ister. “Posta programında taslak aç” seçilebilir veya bağlı Gmail'den gönderilir. Gmail seçilirse önceki grafik adımının {raporId} eki eklenebilir.",
  izinKaydi: "Her zaman onay ister. Kayıtta personel olmalıdır (ör. SGK iş göremezlik raporu olayından gelen kayıt).",
  avansKaydi: "Her zaman onay ister. Tutar alanı para veya sayı tipinde olmalıdır; onaylanınca İzin & Avans ekranına kaydedilir.",
  odeme: "Her zaman onay ister. Onaylandığında Finans > Ödeme Planı ekranına “Diğer” türünde kayıt açılır.",
  telegram_gonder: "Sadece Persis AI > Bağlantılar altında izin verdiğiniz sohbetlere yazar. {raporId} verilirse PNG fotoğraf, PDF belge olarak iletilir.",
  http_al: "Yalnız bağlantıda tanımlı kök adresin altına GET isteği atar. Gelen JSON sütunları önceden bilinmediğinden “Alanları getir” ile öğrenilir.",
  http_gonder: "Gövde boş bırakılırsa kaydın kendisi JSON olarak gönderilir. TC ve IBAN süzgeci uygulanır.",
  mcp_cagir: "Craft veya diğer MCP sunucularının açık araçlarını çağırır. Yanıt sonraki adıma “sonuç” alanı olarak aktarılır.",
  klasore_yaz: "Aynı adlı dosyanın üstüne yazmaz. Metin/CSV yazabilir veya {raporId} vererek PNG/PDF grafik raporu klasöre kaydedebilir.",
};

const KOSUL_DETAY: Record<KosulOp, { aciklama: string; ornek: string }> = {
  "=": { aciklama: "Eşittir (sayıda değer, metinde büyük/küçük harf duyarsız).", ornek: 'izinTuru = "RAPOR"' },
  "≠": { aciklama: "Eşit değildir.", ornek: 'kontrolDurumu ≠ "UYUMLU"' },
  ">": { aciklama: "Büyüktür (sayı veya tarih).", ornek: "kalanGun > 28" },
  "≥": { aciklama: "Büyüktür veya eşittir.", ornek: "yilFmSaat ≥ 240" },
  "<": { aciklama: "Küçüktür (sayı veya tarih).", ornek: "primGunu < 30" },
  "≤": { aciklama: "Küçüktür veya eşittir.", ornek: "vadeyeGun ≤ 3" },
  "içerir": { aciklama: "Metnin içinde aranan parça geçer.", ornek: 'gorev içerir "Müdür"' },
  "içermez": { aciklama: "Metnin içinde aranan parça geçmez.", ornek: 'sube içermez "Depo"' },
  "ile başlar": { aciklama: "Metin verilen ifadeyle başlar.", ornek: 'dosyaNo ile başlar "2026/"' },
  "şunlardan biri": { aciklama: "Noktalı virgül, satır sonu veya rakam gelmeyen virgülle ayrılan değerlerden biriyle eşleşir.", ornek: "cikisKodu şunlardan biri 04; 05; 17" },
  "boş": { aciklama: "Alan boş veya hiç yok.", ornek: "istenCikis boş" },
  "dolu": { aciklama: "Alan boş değil.", ornek: "raporBitis dolu" },
};

const BAGLANTI_ISLEMI_MAP = new Map(BAGLANTI_ISLEMLERI.map((x) => [x.kod, x]));

const Kod = ({ children }: { children: string }) => (
  <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[11.5px]">{children}</code>
);

const H = ({ children }: { children: ReactNode }) => (
  <h3 className="mt-6 mb-2 text-sm font-semibold tracking-tight">{children}</h3>
);

function ayarVarsayilanYaz(v: unknown): string {
  if (v === undefined || v === null || v === "") return "—";
  if (typeof v === "boolean") return v ? "Açık" : "Kapalı";
  if (Array.isArray(v)) return v.length ? v.join(", ") : "Boş liste";
  return String(v);
}

function onayEtiketi(onay: DugumTanimi["onay"]): { metin: string; cls: string } | null {
  if (onay === "daima") return { metin: "Her zaman onay ister", cls: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300" };
  if (onay === "secilir") return { metin: "Önce bana sor seçeneği", cls: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300" };
  if (onay === "bilgi") return { metin: "Bilgi düşer (beklemez)", cls: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" };
  return null;
}

function normalize(s: string): string {
  return s.toLocaleLowerCase("tr");
}

function AlanChipListesi({ alanlar }: { alanlar: Alan[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {alanlar.map((a) => {
        const detay = `${a.etiket} · ${ALAN_TIPI_ETIKET[a.tip]}${a.ornek ? ` · Örnek: ${a.ornek}` : ""}`;
        return (
          <span
            key={a.ad}
            title={detay}
            className="inline-flex items-center gap-1 rounded border bg-muted/40 px-1.5 py-0.5 text-[11px]"
          >
            <span className="font-mono font-medium">{`{${a.ad}}`}</span>
            <span className="text-muted-foreground">{a.etiket}</span>
            <span className="sr-only"> ({detay})</span>
          </span>
        );
      })}
    </div>
  );
}

function DugumKarti({ d }: { d: DugumTanimi }) {
  const onay = onayEtiketi(d.onay);
  const bag = BAGLANTI_ISLEMI_MAP.get(d.kod);
  const ipucu = PRATIK_IPUCU[d.kod];
  const gosterEtiket = (g: NonNullable<AyarAlani["goster"]>) => {
    const kaynak = d.ayarlar.find((x) => x.ad === g.ad);
    const adlar = g.esit.map((val) => {
      if (val === "true") return "Açık";
      if (val === "false") return "Kapalı";
      return kaynak?.secenekler?.find((s) => s.kod === val)?.ad ?? val;
    });
    return `${kaynak?.etiket ?? g.ad}: ${adlar.join(" / ")}`;
  };

  return (
    <article className={cn("rounded-lg border border-l-4 bg-card p-4 shadow-xs", GRUP_RENGI[d.grup].serit)}>
      <div className="flex flex-wrap items-start gap-3">
        <SimgeKutusu tur={d.kod} buyuk />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h4 className="text-sm font-semibold">{d.ad}</h4>
            <Kod>{d.kod}</Kod>
            <Badge variant="outline" className="text-[10px]">{GRUPLAR[d.grup]}</Badge>
            {d.modul && <Badge variant="secondary" className="text-[10px]">{MODULLER[d.modul]}</Badge>}
            {onay && <Badge variant="outline" className={cn("text-[10px]", onay.cls)}>{onay.metin}</Badge>}
            {d.kisi && <Badge variant="outline" className="border-primary/35 bg-primary/10 text-[10px] text-foreground">Kişi kaydı gerekir</Badge>}
            {bag?.acik && <Badge variant="outline" className="text-[10px]">Değişken sütunlar</Badge>}
          </div>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{d.aciklama}</p>
        </div>
      </div>

      {ipucu && (
        <div className="mt-3 flex gap-2 rounded-md bg-muted/50 px-3 py-2 text-xs leading-relaxed">
          <Info className="mt-0.5 size-3.5 shrink-0 text-primary" />
          <span>{ipucu}</span>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="font-medium text-muted-foreground">Gerekli izinler:</span>
        {d.izin?.length ? (
          d.izin.map((iz) => <Kod key={iz}>{iz}</Kod>)
        ) : d.kod === "olay" ? (
          <span className="text-muted-foreground">Seçilen olayın izinleri aranır (“Olaylar ve Tarihler” sekmesine bakın).</span>
        ) : d.kod === "yaklasan" ? (
          <span className="text-muted-foreground">Seçilen tarih konusunun izinleri aranır (“Olaylar ve Tarihler” sekmesine bakın).</span>
        ) : d.kod === "eposta" ? (
          <span className="text-muted-foreground">Onaylayan kişinin yetkisiyle çalışır; “Bağlı Gmail'den gönder” seçilirse <Kod>google.gmail</Kod> gerekir.</span>
        ) : d.onay === "daima" ? (
          <span className="text-muted-foreground">İş onaylayan kişinin yetkisiyle yapılır; ek okuma izni gerekmez.</span>
        ) : (
          <span className="text-muted-foreground">Ek izin gerekmez (akış sahibinin yetkisiyle çalışır).</span>
        )}
        {bag?.kimlikler?.length ? (
          <span className="ml-2 text-muted-foreground">
            • Kimlik alanları TC/IBAN süzgeci dışındadır: {bag.kimlikler.map((k) => <span key={k} className="mr-1 font-mono">{k}</span>)}
          </span>
        ) : null}
      </div>

      <div className="mt-3">
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Ayarlar</div>
        {d.ayarlar.length ? (
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b bg-muted/40 text-left">
                  <th className="p-2 font-medium">Ayar</th>
                  <th className="p-2 font-medium">Tip</th>
                  <th className="p-2 font-medium">Varsayılan</th>
                  <th className="p-2 font-medium">Seçenekler / İpucu</th>
                </tr>
              </thead>
              <tbody>
                {d.ayarlar.map((ay) => (
                  <tr key={ay.ad} className="border-b border-dotted last:border-b-0 align-top">
                    <td className="p-2 font-medium whitespace-nowrap">
                      {ay.etiket}
                      {ay.zorunlu && <span className="ml-0.5 text-rose-600 dark:text-rose-400" title="Zorunlu">*</span>}
                      <div className="font-mono text-[10px] font-normal text-muted-foreground">{ay.ad}</div>
                    </td>
                    <td className="p-2 whitespace-nowrap text-muted-foreground">
                      {AYAR_TIPI_ETIKET[ay.tip]}
                      {ay.alanTipi?.length ? <div className="text-[10px]">({ay.alanTipi.map((t) => ALAN_TIPI_ETIKET[t]).join(", ")})</div> : null}
                      {ay.baglantiTuru ? <div className="text-[10px]">Tür: {BAGLANTI_TURLERI[ay.baglantiTuru as BaglantiTuru]?.ad ?? ay.baglantiTuru}</div> : null}
                    </td>
                    <td className="p-2 whitespace-nowrap text-muted-foreground">{ayarVarsayilanYaz(ay.varsayilan)}</td>
                    <td className="p-2 text-muted-foreground">
                      {ay.secenekler?.length ? (
                        <div className="mb-0.5 flex flex-wrap gap-1">
                          {ay.secenekler.map((sc) => (
                            <span key={sc.kod} className="rounded bg-secondary/70 px-1 py-0.5 text-[10.5px] text-foreground">
                              {sc.ad || "(Hepsi)"}
                            </span>
                          ))}
                        </div>
                      ) : null}
                      {ay.goster && <div className="text-[10.5px] text-amber-700 dark:text-amber-400">Görünme koşulu: {gosterEtiket(ay.goster)}</div>}
                      {ay.ipucu && <div>{ay.ipucu}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Ek ayar gerekmez.</p>
        )}
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Çıkışlar</div>
          <div className="flex flex-wrap gap-1.5">
            {d.cikislar.length ? d.cikislar.map((c) => (
              <Badge
                key={c.kod}
                variant="outline"
                className={cn(
                  "text-[11px]",
                  c.olumsuz
                    ? "border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                    : "border-emerald-600/35 bg-emerald-600/10 text-emerald-700 dark:text-emerald-300",
                )}
              >
                {c.ad || "Devam"}
              </Badge>
            )) : d.kod === "dal" ? (
              <span className="text-xs text-muted-foreground">Dinamik: tanımladığınız her dal ayrı çıkış olur + sabit <b>Diğer</b> çıkışı.</span>
            ) : d.kod === "siniflandir" ? (
              <span className="text-xs text-muted-foreground">Dinamik: verdiğiniz her sınıf ayrı çıkış olur + sabit <b>Hiçbiri</b> çıkışı.</span>
            ) : d.kod === "sor" ? (
              <span className="text-xs text-muted-foreground">Dinamik: yazdığınız her seçenek ayrı çıkış olur + <b>Kaç gün beklensin</b> &gt; 0 ise <b>Süre doldu</b> çıkışı.</span>
            ) : (
              <span className="text-xs text-muted-foreground">Çıkış yok (akışı sonlandırır).</span>
            )}
          </div>
        </div>

        <div>
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Ürettiği Alanlar</div>
          {d.alanlar?.length ? (
            <div className="space-y-1">
              <AlanChipListesi alanlar={d.alanlar} />
              {(d.kod === "agent" || d.kod === "modeleSor") && (
                <p className="text-[11px] text-muted-foreground">Ek olarak “Yanıttan ayrılacak bilgiler” alanında yazdığınız adlar da ayrı alan olarak eklenir.</p>
              )}
            </div>
          ) : bag?.acik ? (
            <p className="text-xs text-muted-foreground">Sütunlar kaynağa göre değişir; düzenleyicide “Alanları getir” ile öğrenilir.</p>
          ) : d.kod === "olay" ? (
            <p className="text-xs text-muted-foreground">Seçilen olayın alanlarını aktarır (“Olaylar ve Tarihler” sekmesine bakın).</p>
          ) : d.kod === "yaklasan" ? (
            <p className="text-xs text-muted-foreground">Seçilen tarih konusunun alanlarını aktarır (“Olaylar ve Tarihler” sekmesine bakın).</p>
          ) : d.kod === "hesapla" ? (
            <p className="text-xs text-muted-foreground">Tanımladığınız formül alan adlarını ekler veya günceller.</p>
          ) : d.kod === "ozetle" ? (
            <p className="text-xs text-muted-foreground">Gruplama alanları, <Kod>kayitSayisi</Kod> ve tanımlanan toplam adları üretilir.</p>
          ) : d.kod === "rapor" || d.kod === "sorgu" ? (
            <p className="text-xs text-muted-foreground">Seçilen raporun veya kayıtlı Veri Modeli sorgusunun sütunlarını taşır.</p>
          ) : (
            <p className="text-xs text-muted-foreground">Gelen kayıtlara ek alan yazmaz; mevcut alanları korur.</p>
          )}
          {d.kod === "elle" && (
            <p className="mt-1 text-[11px] text-muted-foreground">“Çalıştırırken sorulacak bilgiler” listesinde tanımladığınız alanlar da kayda eklenir.</p>
          )}
        </div>
      </div>
    </article>
  );
}

function GenelBolumu() {
  const istatistik = [
    ["Düğüm / Nod", DUGUMLER.length, `${GRUP_SIRASI.length} grup`],
    ["Program Olayı", OLAYLAR.length, `${BAGLANTI_OLAYLARI.length} dış bağlantı olayı dahil`],
    ["Yaklaşan Tarih", TARIH_KONULARI.length, "otomatik hatırlatma konusu"],
    ["Formül Fonksiyonu", AKIS_FONKSIYONLARI.length, "ondalık tam hesap"],
    ["Dış Bağlantı", Object.keys(BAGLANTI_TURLERI).length, "+ Google kurumsal"],
    ["Hazır Şablon", AKIS_SABLONLARI.length, "tek tıkla taslak"],
  ] as const;

  const haller: Array<[string, string, string]> = [
    ["SIRADA", "Sırada", "Çalışma oluşturuldu; zamanlayıcının almasını bekliyor."],
    ["ÇALIŞIYOR", "Çalışıyor", "Adımlar sunucuda sırayla işleniyor."],
    ["BEKLİYOR", "Bekliyor", "Onay kartı, soru, süre veya alt akışın bitmesi bekleniyor."],
    ["BİTTİ", "Bitti", "Tüm dallar sorunsuz tamamlandı."],
    ["HATA", "Hata", "Bir adım hata verdi ve “Dur” seçeneğiyle durduruldu; kaldığı adımdan sürdürülebilir."],
    ["DURDURULDU", "Durduruldu", "Kullanıcı tarafından durduruldu veya akış silindi."],
  ];

  return (
    <div className="space-y-4 text-sm leading-relaxed">
      <p>
        <b>Otomasyon</b> (<Kod>AI &gt; Otomasyon</Kod>), tek bir tetikleyiciyle başlayan ve kayıt listesini adımdan adıma işleyen görsel akış aracıdır.
        Bütün akışlar kapalı ağda, programın kendi sunucusunda çalışır. Kural, node ve ayar tanımları tek kaynaktan gelir; bu yardım sayfası da doğrudan canlı katalogdan beslenir.
      </p>

      <div className="grid gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {istatistik.map(([baslik, sayi, alt]) => (
          <div key={baslik} className="rounded-lg border bg-card p-3">
            <div className="text-xl font-bold tabular-nums">{sayi}</div>
            <div className="text-xs font-medium">{baslik}</div>
            <div className="text-[11px] text-muted-foreground">{alt}</div>
          </div>
        ))}
      </div>

      <H>Temel kavramlar</H>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-lg border p-3 text-xs leading-relaxed">
          <div className="mb-1 font-semibold">Akış, Düğüm (Nod) ve Bağlantı</div>
          <p className="text-muted-foreground">Her <b>akış</b> bir çizimdir. Kutular <b>düğüm</b>, oklar <b>bağlantı</b>dır. Okların üzerinde bir <b>kayıt listesi</b> gezer; her düğüm gelen kayıtları okur, süzer, dönüştürür veya işlem yapar.</p>
        </div>
        <div className="rounded-lg border p-3 text-xs leading-relaxed">
          <div className="mb-1 font-semibold">Kayıt ve İç Alanlar</div>
          <p className="text-muted-foreground">Her kayıt örneğin bir personel, ödeme veya belgedir. Alanlar <Kod>{"{adSoyad}"}</Kod> gibi yazılır. Alt çizgiyle başlayan alanlar (<Kod>_id</Kod>, <Kod>_anahtar</Kod>, <Kod>_tarih</Kod>) iç alandır; ekranda görünmez ama iki daldan gelen aynı kaydı birleştirmede tekilleştirmeye yarar.</p>
        </div>
      </div>

      <H>Ekranın 4 bölümü ve düzenleyici</H>
      <ul className="list-disc space-y-1 pl-5 text-xs">
        <li><b>Akışlar:</b> tüm firmaların akışlarını listeler; açma/kapama anahtarı, kopyalama, düzenleme ve silme buradadır. Yeni akış için <b>Yeni akış</b> düğmesini kullanın.</li>
        <li><b>Onay kutusu:</b> insan onayı, seçenekli soru ve uyarı kayıtlarının düştüğü yerdir. Karar vermek için <Kod>otomasyon.onayla</Kod> izni gerekir.</li>
        <li><b>Çalışmalar:</b> geçmiş ve süren çalışmaların adım adım izini, geçen kayıt örneklerini (adım başına ilk 50 kayıt) ve hata mesajlarını gösterir.</li>
        <li><b>Şablonlar:</b> modüle göre süzülebilir hazır akışlar. <b>Kullan</b> ile taslak olarak açılır, düzenleyip yayımlayabilirsiniz.</li>
        <li><b>Tuval düzenleyici:</b> solda düğüm paleti, ortada sürükle-bırak tuval, sağda seçili düğümün ayar paneli bulunur. Ayar panelindeki alanlar bu kılavuzdaki katalogla birebir aynıdır.</li>
      </ul>

      <H>Taslak, sürüm, yayın ve deneme modu</H>
      <div className="grid gap-2 sm:grid-cols-3 text-xs">
        <div className="rounded-md border bg-card p-3">
          <div className="font-semibold">Taslak &amp; Sürüm</div>
          <p className="mt-1 text-muted-foreground">Kaydedilen taslak çalışan akışı bozmaz. <b>Yayına al</b> yeni bir sürüm oluşturur ve akışı açar. Eski sürümler taslağa geri alınabilir.</p>
        </div>
        <div className="rounded-md border bg-card p-3">
          <div className="font-semibold">Dene Modu</div>
          <p className="mt-1 text-muted-foreground"><b>Dene</b> düğmesi hiçbir yere yazmaz. Son gerçek kayıtla, yoksa örnek değerlerle çalışır. Beklemeler atlanır, insan soruları ilk çıkıştan ilerler.</p>
        </div>
        <div className="rounded-md border bg-card p-3">
          <div className="font-semibold">Adım Kapatma &amp; Not</div>
          <p className="mt-1 text-muted-foreground">Herhangi bir düğümde <b>Bu adımı atla (kapalı)</b> işaretlenebilir; kayıtlar değişiklik olmadan geçer. Not alanıyla ekibe açıklama bırakılabilir.</p>
        </div>
      </div>

      <H>Çalışma halleri</H>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full border-collapse text-xs">
          <thead><tr className="border-b bg-muted/40 text-left"><th className="p-2">Durum</th><th className="p-2">Etiket</th><th className="p-2">Anlamı</th></tr></thead>
          <tbody>
            {haller.map(([kod, ad, aciklama]) => (
              <tr key={kod} className="border-b border-dotted last:border-b-0">
                <td className="p-2 font-mono">{kod}</td>
                <td className="p-2 font-medium">{ad}</td>
                <td className="p-2 text-muted-foreground">{aciklama}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <H>Zamanlayıcı ve çalışma sınırları</H>
      <ul className="list-disc space-y-1 pl-5 text-xs">
        <li>Zamanlayıcı <b>20 saniyede bir</b> çalışmayı kontrol eder; aynı anda en çok <b>2 çalışma</b> yürütür (tek sunucu süreci varsayılır).</li>
        <li>Her adımdan sonra durum veritabanına yazılır; sunucu yeniden başlarsa çalışma kaldığı adımdan sürer. Yazan bir adımın ortasında sunucu kapanırsa çift kayıt olmasın diye çalışma hatayla durur.</li>
        <li>Akış başka akışı çağırabilir; zincir en çok <b>8 akış</b>tır ve döngü reddedilir.</li>
        <li>Biten çalışmalar <b>90 gün</b> boyunca, adım başına <b>ilk 50 kayıt</b> örneğiyle saklanır.</li>
        <li>Zamanlayıcı sunucu ayarında <Kod>TT_OTOMASYON_ZAMANLAYICI=0</Kod> ile kapatılabilir.</li>
      </ul>

      <H>Yetki, onay ve güvenlik kuralları</H>
      <div className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3.5 text-xs leading-relaxed">
        <div className="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300"><ShieldCheck className="size-4" /> Önemli Güvenlik İlkeleri</div>
        <ul className="list-disc space-y-1 pl-5">
          <li><b>Okuma ve yayın yetkisi:</b> Akış, yayımlayan kişinin (sahibinin) yetkisiyle okur. Sahibinde olmayan izni isteyen akış yayımlanmaz.</li>
          <li><b>Onay ve yazma yetkisi:</b> Onaylanan iş <b>onaylayanın</b> yetkisiyle yapılır ve denetim izine yazılır. Belli bir kişiye atanan kartı yalnız o kişi veya akış sahibi yanıtlar.</li>
          <li><b>Her zaman onay isteyenler:</b> E-posta, Ödeme planına ekle, İzin kaydı öner, Avans kaydı öner, Bordroya tutar öner.</li>
          <li><b>“Önce bana sor” seçeneği olanlar:</b> Görev aç, Takvime ekle, Kanala yaz, Not yaz, Belge üret ve dış bağlantı yazma adımları.</li>
          <li><b>Bordroya yazma kuralı:</b> <Kod>bordroKalemi</Kod> doğrudan bordroya yazmaz; <b>Aylık Bordro</b> üst şeridine (<i>“Modüllerden gelen tutarlar…”</i> / <b>İncele</b>) öneri düşürür, bordroya yalnız kullanıcı onayıyla işlenir.</li>
          <li><b>Kişisel veri ve gizlilik:</b> TC ve IBAN akış kayıtlarına girmez. Ücret ve tutar alanları <Kod>alan.ucret</Kod> izni olmayan kullanıcıya gösterilmez. Serbest kod adımı ve internetten gelen doğrudan tetikleyici yoktur.</li>
          <li><b>Saat dilimi:</b> Tüm zaman, tarih ve dönem hesapları Türkiye saatine (<Kod>Europe/Istanbul</Kod>, UTC+3) göredir.</li>
        </ul>
      </div>

      <H>Hata yönetimi</H>
      <p className="text-xs text-muted-foreground">Her düğümün <b>Ad, hata ve not</b> bölümünde yeniden deneme sayısı, bekleme süresi (dk) ve <b>Hata olursa</b> davranışı ayarlanabilir:</p>
      <div className="grid gap-2 sm:grid-cols-3 text-xs">
        <div className="rounded-md border p-3"><b>Akış dursun (sonra sürdürülebilir)</b><p className="mt-1 text-muted-foreground">Çalışma hatayla durur; sorun giderilince kaldığı adımdan sürdürülebilir. Akış sahibine uyarı düşer.</p></div>
        <div className="rounded-md border p-3"><b>O kaydı atla, devam et</b><p className="mt-1 text-muted-foreground">Hata veren kayıt atlanır, diğer kayıtlarla akış sürer.</p></div>
        <div className="rounded-md border p-3"><b>“Hata olursa” çıkışından git</b><p className="mt-1 text-muted-foreground">Düğümde <b>Hata</b> çıkışı açılır; kayıt <Kod>hataMesaji</Kod> alanıyla o kola yönlendirilir (ör. uyarı açma).</p></div>
      </div>
    </div>
  );
}

function DugumlerBolumu() {
  const [arama, setArama] = useState("");
  const [grup, setGrup] = useState<GrupKodu | "hepsi">("hepsi");
  const [modul, setModul] = useState<ModulKodu | "hepsi">("hepsi");

  const grupSayilari = useMemo(() => {
    const m = new Map<GrupKodu, number>();
    for (const d of DUGUMLER) m.set(d.grup, (m.get(d.grup) ?? 0) + 1);
    return m;
  }, []);

  const moduller = useMemo(() => {
    const set = new Set<ModulKodu>();
    for (const d of DUGUMLER) if (d.modul) set.add(d.modul);
    return [...set].sort((x, y) => MODULLER[x].localeCompare(MODULLER[y], "tr"));
  }, []);

  const suzulen = useMemo(() => {
    const q = normalize(arama.trim());
    return DUGUMLER.filter((d) => {
      if (grup !== "hepsi" && d.grup !== grup) return false;
      if (modul !== "hepsi" && d.modul !== modul) return false;
      if (!q) return true;
      const metin = [
        d.ad, d.kod, d.aciklama, GRUPLAR[d.grup], d.modul ? MODULLER[d.modul] : "",
        ...(d.izin ?? []),
        ...d.ayarlar.flatMap((a) => [a.ad, a.etiket, a.ipucu ?? "", ...(a.secenekler?.map((s) => s.ad) ?? [])]),
        ...(d.alanlar?.flatMap((a) => [a.ad, a.etiket]) ?? []),
        PRATIK_IPUCU[d.kod] ?? "",
      ].join(" ");
      return normalize(metin).includes(q);
    });
  }, [arama, grup, modul]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input
            value={arama}
            onChange={(e) => setArama(e.target.value)}
            placeholder="Düğüm, kod, ayar, alan veya izin ara…"
            aria-label="Düğüm ara"
            className="h-9 pr-8 pl-8 text-sm"
          />
          {arama && (
            <button
              type="button"
              onClick={() => setArama("")}
              aria-label="Aramayı temizle"
              className="absolute top-2.5 right-2.5 text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
        <div className="w-48">
          <Secim
            deger={modul === "hepsi" ? null : modul}
            degisti={(v) => setModul((v as ModulKodu | null) ?? "hepsi")}
            secenekler={moduller.map((m) => ({ deger: m, etiket: MODULLER[m] }))}
            bos="Tüm modüller"
            etiket="Modüle göre süz"
            className="h-9"
          />
        </div>
        <Badge variant="secondary" className="text-xs tabular-nums">{suzulen.length} / {DUGUMLER.length}</Badge>
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Düğüm grupları">
        <button
          type="button"
          aria-pressed={grup === "hepsi"}
          onClick={() => setGrup("hepsi")}
          className={cn("rounded-full border px-3 py-1 text-xs transition-colors", grup === "hepsi" ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent")}
        >
          Tümü ({DUGUMLER.length})
        </button>
        {GRUP_SIRASI.map((g) => (
          <button
            key={g}
            type="button"
            aria-pressed={grup === g}
            onClick={() => setGrup(g)}
            className={cn("rounded-full border px-3 py-1 text-xs transition-colors", grup === g ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent")}
          >
            {GRUPLAR[g]} ({grupSayilari.get(g) ?? 0})
          </button>
        ))}
      </div>

      {grup !== "hepsi" && (
        <div className="rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <b className="text-foreground">{GRUPLAR[grup]}:</b> {GRUP_ACIKLAMASI[grup]}
        </div>
      )}

      {suzulen.length ? (
        <div className="space-y-3">
          {suzulen.map((d) => <DugumKarti key={d.kod} d={d} />)}
        </div>
      ) : (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          Süzgece uyan düğüm bulunamadı. Aramayı veya seçimleri temizleyin.
        </div>
      )}
    </div>
  );
}

function OlaylarBolumu() {
  const [arama, setArama] = useState("");
  const q = normalize(arama.trim());

  const olaylar = useMemo(() => OLAYLAR.filter((o) => {
    if (!q) return true;
    return normalize([o.ad, o.kod, o.aciklama, MODULLER[o.modul], ...o.izin, ...o.alanlar.flatMap((a) => [a.ad, a.etiket])].join(" ")).includes(q);
  }), [q]);

  const konular = useMemo(() => TARIH_KONULARI.filter((k) => {
    if (!q) return true;
    return normalize([k.ad, k.kod, MODULLER[k.modul], ...k.izin, ...k.alanlar.flatMap((a) => [a.ad, a.etiket])].join(" ")).includes(q);
  }), [q]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input value={arama} onChange={(e) => setArama(e.target.value)} placeholder="Olay, tarih konusu, kod veya alan ara…" aria-label="Olay ve tarih konusu ara" className="h-9 pr-8 pl-8 text-sm" />
          {arama && (
            <button type="button" onClick={() => setArama("")} aria-label="Aramayı temizle" className="absolute top-2.5 right-2.5 text-muted-foreground hover:text-foreground">
              <X className="size-4" />
            </button>
          )}
        </div>
        <Badge variant="secondary" className="text-xs tabular-nums">{olaylar.length} olay · {konular.length} tarih</Badge>
      </div>

      <H>Program ve Dış Bağlantı Olayları ({OLAYLAR.length})</H>
      <p className="text-xs text-muted-foreground">
        <b>Programda bir şey olunca</b> (<Kod>olay</Kod>) tetikleyicisinde seçilir. “Kayıt tablosu izlenir” işaretli olaylar anlık kanca yerine yarım dakika–iki dakika içinde otomatik algılanır.
      </p>
      {olaylar.length ? (
        <div className="space-y-2.5">
          {olaylar.map((o) => (
            <div key={o.kod} className="rounded-lg border bg-card p-3.5 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-sm font-semibold">{o.ad}</span>
                <Kod>{o.kod}</Kod>
                <Badge variant="secondary" className="text-[10px]">{MODULLER[o.modul]}</Badge>
                {o.izlenir ? (
                  <Badge variant="outline" className="text-[10px]">İzlenir (~30 sn–2 dk)</Badge>
                ) : (
                  <Badge variant="outline" className="border-emerald-600/35 bg-emerald-600/10 text-[10px] text-emerald-700 dark:text-emerald-300">Anlık kanca</Badge>
                )}
              </div>
              <p className="mt-1 text-muted-foreground">{o.aciklama}</p>
              <div className="mt-2 flex flex-wrap items-center gap-1">
                <span className="font-medium text-muted-foreground">İzinler:</span>
                {o.izin.map((iz) => <Kod key={iz}>{iz}</Kod>)}
              </div>
              <div className="mt-2">
                <div className="mb-1 text-[10.5px] font-medium text-muted-foreground">Taşıdığı alanlar</div>
                <AlanChipListesi alanlar={o.alanlar} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">Süzgece uyan olay yok.</p>
      )}

      <H>Yaklaşan Tarih Konuları ({TARIH_KONULARI.length})</H>
      <p className="text-xs text-muted-foreground">
        <b>Tarih yaklaşınca</b> (<Kod>yaklasan</Kod>) tetikleyicisinde seçilir. Belirttiğiniz saatte taranır ve hedef tarihe tam “kaç gün kala” değeri kadar gün kaldığında her kayıt için bir kez tetiklenir.
      </p>
      {konular.length ? (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b bg-muted/40 text-left">
                <th className="p-2 font-medium">Konu</th>
                <th className="p-2 font-medium">Modül</th>
                <th className="p-2 font-medium">İzinler</th>
                <th className="p-2 font-medium">Alanlar</th>
              </tr>
            </thead>
            <tbody>
              {konular.map((k) => (
                <tr key={k.kod} className="border-b border-dotted last:border-b-0 align-top">
                  <td className="p-2 whitespace-nowrap"><div className="font-medium">{k.ad}</div><Kod>{k.kod}</Kod></td>
                  <td className="p-2 whitespace-nowrap"><Badge variant="secondary" className="text-[10px]">{MODULLER[k.modul]}</Badge></td>
                  <td className="p-2"><div className="flex flex-wrap gap-1">{k.izin.map((iz) => <Kod key={iz}>{iz}</Kod>)}</div></td>
                  <td className="p-2"><AlanChipListesi alanlar={k.alanlar} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">Süzgece uyan tarih konusu yok.</p>
      )}
    </div>
  );
}

function FormullerBolumu() {
  const [arama, setArama] = useState("");
  const q = normalize(arama.trim());

  const fonksiyonlar = useMemo(() => AKIS_FONKSIYONLARI.filter((f) => {
    if (!q) return true;
    return normalize([f.ad, f.aciklama, f.ornek, f.parametreler.join(" ")].join(" ")).includes(q);
  }), [q]);

  return (
    <div className="space-y-4 text-sm leading-relaxed">
      <div className="grid gap-2.5 sm:grid-cols-2 text-xs">
        <div className="rounded-lg border bg-card p-3">
          <div className="font-semibold">Metin içinde yer tutucular</div>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-muted-foreground">
            <li><Kod>{"{adSoyad}"}</Kod> — alanın ham değerini yazar (tarihler <Kod>GG.AA.YYYY</Kod> olur).</li>
            <li><Kod>{"{net:TL}"}</Kod> — sayıyı Türk Lirası biçiminde yazar (ör. <Kod>28.075,50 TL</Kod>).</li>
            <li>Ayar kutusunda tek başına <Kod>{"{tutar}"}</Kod> yazılırsa ham değer aktarılır; cümle içindeyse metne çevrilir.</li>
            <li>Kayıtta olmayan bir alan adı yazılırsa adım bunu hata sayar.</li>
          </ul>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <div className="font-semibold">Formül yazım kuralları</div>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-muted-foreground">
            <li>Alanlar <Kod>{"{ucret}"}</Kod> veya <Kod>[ucret]</Kod> şeklinde yazılır.</li>
            <li>Fonksiyon parametreleri <b>noktalı virgül</b> (<Kod>;</Kod>) ile ayrılır.</li>
            <li>Sayılar ondalık olarak tam (<Kod>Decimal</Kod>) hesaplanır; kayan nokta hatası oluşmaz.</li>
            <li>Hazır sabitler: <Kod>DOĞRU</Kod>, <Kod>YANLIŞ</Kod>, <Kod>BOŞ</Kod>.</li>
            <li>Boş değer koruması için <Kod>{"BOŞSA({net}; 0)"}</Kod>, sıfıra bölmede <Kod>{"BÖL(a; b; 0)"}</Kod> kullanın.</li>
          </ul>
        </div>
      </div>

      <H>Standart Personel Alanları ({PERSONEL_ALANLARI.length})</H>
      <p className="text-xs text-muted-foreground">
        Kişisi olan her kayıtta bu alanlar bulunur. Akış sahibinin <Kod>alan.ucret</Kod> izni yoksa <Kod>ucret</Kod> alanı boş gelir.
      </p>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full border-collapse text-xs">
          <thead><tr className="border-b bg-muted/40 text-left"><th className="p-2">Alan</th><th className="p-2">Etiket</th><th className="p-2">Tip</th><th className="p-2">Örnek</th></tr></thead>
          <tbody>
            {PERSONEL_ALANLARI.map((p) => (
              <tr key={p.ad} className="border-b border-dotted last:border-b-0">
                <td className="p-2 font-mono">{`{${p.ad}}`}</td>
                <td className="p-2">{p.etiket}</td>
                <td className="p-2 text-muted-foreground">{ALAN_TIPI_ETIKET[p.tip]}</td>
                <td className="p-2 font-mono text-muted-foreground">{p.ornek || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <H>Koşul Operatörleri ({KOSUL_OPLARI.length})</H>
      <p className="text-xs text-muted-foreground">
        <b>Koşul</b>, <b>Çoklu dal</b> ve <b>Süz</b> adımlarında birden fazla satır <Kod>VE</Kod> (hepsi tutmalı) veya <Kod>VEYA</Kod> (en az biri tutmalı) ile bağlanır.
      </p>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full border-collapse text-xs">
          <thead><tr className="border-b bg-muted/40 text-left"><th className="p-2">Operatör</th><th className="p-2">Açıklama</th><th className="p-2">Örnek</th></tr></thead>
          <tbody>
            {KOSUL_OPLARI.map((op) => (
              <tr key={op} className="border-b border-dotted last:border-b-0">
                <td className="p-2 font-mono font-semibold">{op}</td>
                <td className="p-2 text-muted-foreground">{KOSUL_DETAY[op].aciklama}</td>
                <td className="p-2 font-mono text-[11px]">{KOSUL_DETAY[op].ornek}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <H>Formül Fonksiyonları ({AKIS_FONKSIYONLARI.length})</H>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input value={arama} onChange={(e) => setArama(e.target.value)} placeholder="Fonksiyon adı, açıklama veya örnek ara…" aria-label="Fonksiyon ara" className="h-9 pr-8 pl-8 text-sm" />
          {arama && (
            <button type="button" onClick={() => setArama("")} aria-label="Aramayı temizle" className="absolute top-2.5 right-2.5 text-muted-foreground hover:text-foreground">
              <X className="size-4" />
            </button>
          )}
        </div>
        <Badge variant="secondary" className="text-xs tabular-nums">{fonksiyonlar.length} / {AKIS_FONKSIYONLARI.length}</Badge>
      </div>
      {fonksiyonlar.length ? (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full border-collapse text-xs">
            <thead><tr className="border-b bg-muted/40 text-left"><th className="p-2">İmza</th><th className="p-2">Açıklama</th><th className="p-2">Örnek</th></tr></thead>
            <tbody>
              {fonksiyonlar.map((fn) => (
                <tr key={fn.ad} className="border-b border-dotted last:border-b-0 align-top">
                  <td className="p-2 font-mono whitespace-nowrap">
                    <b>{fn.ad}</b>({fn.parametreler.join("; ")})
                  </td>
                  <td className="p-2 text-muted-foreground">{fn.aciklama}</td>
                  <td className="p-2 font-mono text-[11px]">{fn.ornek}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">Süzgece uyan fonksiyon yok.</p>
      )}
    </div>
  );
}

function BaglantilarBolumu() {
  const turler = Object.entries(BAGLANTI_TURLERI) as Array<[BaglantiTuru, (typeof BAGLANTI_TURLERI)[BaglantiTuru]]>;
  const googleIslemler = BAGLANTI_ISLEMLERI.filter((x) => x.tur === "google");
  const googleOlaylar = BAGLANTI_OLAYLARI.filter((o) => o.kod === "gelenEposta");

  const turOlaylari = (tur: BaglantiTuru) => {
    if (tur === "telegram") return BAGLANTI_OLAYLARI.filter((o) => o.kod === "telegramIleti");
    if (tur === "klasor") return BAGLANTI_OLAYLARI.filter((o) => o.kod === "klasorDosya");
    if (tur === "webhook") return BAGLANTI_OLAYLARI.filter((o) => o.kod === "webhook");
    return [];
  };

  return (
    <div className="space-y-4 text-sm leading-relaxed">
      <p className="text-xs text-muted-foreground">
        Dış servis bağlantıları <b>AI &gt; Bağlantılar</b> ekranında tanımlanır. Gizli anahtarlar veritabanında şifreli saklanır ve hiçbir yanıtta geri döndürülmez.
        Google dışı okuma ve yazma adımları <Kod>baglanti.kullan</Kod>, Google adımları ilgili <Kod>google.*</Kod> (<Kod>google.gmail</Kod> dahil) iznini ister.
        Yıldızlı (<span className="text-rose-600 dark:text-rose-400">*</span>) alanlar zorunludur.
      </p>

      <div className="space-y-3">
        {turler.map(([tur, t]) => {
          const islemler = BAGLANTI_ISLEMLERI.filter((x) => x.tur === tur || (mcpMi(tur) && x.tur === "mcp"));
          const olaylar = turOlaylari(tur);
          return (
            <article key={tur} className="rounded-lg border bg-card p-4 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Plug2 className="size-4 text-primary" />
                <h4 className="text-sm font-semibold">{t.ad}</h4>
                <Kod>{tur}</Kod>
                {t.sayfa && (
                  <a
                    href={t.sayfa}
                    target="_blank"
                    rel="noreferrer"
                    className="ml-auto inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                  >
                    Kurulum sayfası <ExternalLink className="size-3" />
                  </a>
                )}
              </div>
              <p className="mt-1 text-muted-foreground">{t.aciklama}</p>

              <div className="mt-3">
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Kurulum adımları</div>
                <ol className="list-decimal space-y-1 pl-5">
                  {t.adimlar.map((adim, i) => <li key={i}>{adim}</li>)}
                </ol>
              </div>

              {t.alanlar.length > 0 && (
                <div className="mt-3">
                  <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Bağlantı alanları</div>
                  <div className="flex flex-wrap gap-1.5">
                    {t.alanlar.map((al) => (
                      <Badge key={al.ad} variant="outline" className="gap-1 text-[10.5px]">
                        {al.gizli && <Lock className="size-3 text-amber-600 dark:text-amber-400" />}
                        {al.etiket}
                        {al.zorunlu && <span className="text-rose-600 dark:text-rose-400" title="Zorunlu" aria-label="Zorunlu">*</span>}
                        {al.gizli && <span className="text-muted-foreground">(şifreli)</span>}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}

              {(islemler.length > 0 || olaylar.length > 0) && (
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {islemler.length > 0 && (
                    <div>
                      <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Bağlı düğümler</div>
                      <div className="flex flex-wrap gap-1.5">
                        {islemler.map((is) => (
                          <span key={is.kod} className="inline-flex items-center gap-1 rounded border bg-muted/40 px-1.5 py-0.5 text-[11px]">
                            <SimgeKutusu tur={is.kod} />
                            <span>{is.ad}</span>
                            <span className="text-[10px] text-muted-foreground">({is.yazan ? "yazar" : "okur"})</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {olaylar.length > 0 && (
                    <div>
                      <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Tetiklediği olaylar</div>
                      <div className="flex flex-wrap gap-1.5">
                        {olaylar.map((ol) => (
                          <Badge key={ol.kod} variant="secondary" className="text-[11px]">{ol.ad} (<span className="font-mono">{ol.kod}</span>)</Badge>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}

        <article className="rounded-lg border bg-card p-4 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <Plug2 className="size-4 text-primary" />
            <h4 className="text-sm font-semibold">Google Kurumsal (Drive, Takvim, Tablolar, Gmail)</h4>
            <Kod>google</Kod>
          </div>
          <p className="mt-1 text-muted-foreground"><b>Ayarlar &gt; Google Workspace</b> bağlantısı açıldığında aşağıdaki düğümler ve gelen e-posta olayı kullanılabilir.</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <div>
              <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Bağlı düğümler</div>
              <div className="flex flex-wrap gap-1.5">
                {googleIslemler.map((is) => (
                  <span key={is.kod} className="inline-flex items-center gap-1 rounded border bg-muted/40 px-1.5 py-0.5 text-[11px]">
                    <SimgeKutusu tur={is.kod} />
                    <span>{is.ad}</span>
                    <span className="text-[10px] text-muted-foreground">({is.yazan ? "yazar" : "okur"})</span>
                  </span>
                ))}
                <span className="inline-flex items-center gap-1 rounded border bg-muted/40 px-1.5 py-0.5 text-[11px]">
                  <SimgeKutusu tur="eposta" />
                  <span>E-posta (Gmail'den gönder)</span>
                  <span className="text-[10px] text-muted-foreground">(yazar, onaylı · google.gmail)</span>
                </span>
              </div>
            </div>
            <div>
              <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Tetiklediği olaylar</div>
              <div className="flex flex-wrap gap-1.5">
                {googleOlaylar.map((ol) => (
                  <Badge key={ol.kod} variant="secondary" className="text-[11px]">{ol.ad} (<span className="font-mono">{ol.kod}</span>)</Badge>
                ))}
              </div>
            </div>
          </div>
        </article>
      </div>
    </div>
  );
}

function OrneklerBolumu() {
  const [modul, setModul] = useState<ModulKodu | "hepsi">("hepsi");
  const moduller = useMemo(() => [...new Set(AKIS_SABLONLARI.map((s) => s.modul))], []);
  const sablonlar = useMemo(() => AKIS_SABLONLARI.filter((s) => modul === "hepsi" || s.modul === modul), [modul]);

  const rehberler = [
    {
      baslik: "1. Ay sonu eksik gün ve IBAN kontrolü → tek görev",
      ozet: "İki farklı veri kaynağını paralel okuyup birleştirerek ekibe tek özet görev açar.",
      adimlar: [
        "Belirli zamanda (zaman): Her ayın 28'i, saat 09:00; tatile denk gelirse sonraki iş günü.",
        "1. kol: Eksik gün farkları (eksikGun, yalnizFark: Açık) → Listeye çevir (liste).",
        "2. kol: Ay özeti (ayOzeti) → Süz (ibanEksik > 0) → Listeye çevir (liste).",
        "Birleştir (birlestir): İki koldan gelen listeleri bekler ve tek akışta toplar.",
        "Listeye çevir ({liste}) → Görev aç (gorev): Açıklamaya {liste}, son tarih +2 gün.",
      ],
    },
    {
      baslik: "2. SGK raporu gelince onaylı izin önerme",
      ozet: "Rapor klasöründen okunan yeni raporları süzer ve onaya bağlı olarak İzin & Avans'a işler.",
      adimlar: [
        "Programda bir şey olunca (olay): sgkRapor (SGK iş göremezlik raporu geldi).",
        "Süz (filtre): izneAktarildi = HAYIR VE raporBitis dolu.",
        "İzin kaydı öner (izinKaydi): Tür RAPOR, başlangıç raporBaslangic, bitiş raporBitis.",
        "Bu adım her zaman onay ister; onaylayan kişi Onay kutusundan onaylayınca İzin & Avans'a yazılır.",
      ],
    },
    {
      baslik: "3. Aylık bordro maliyeti grafik rapor + Gmail / Telegram",
      ozet: "Kilitli veya taslak bordro maliyetlerini özetler, görsel grafik üretir ve ekle gönderir.",
      adimlar: [
        "Belirli zamanda (zaman) veya Ay kilitlendi (olay: kilit) ile başlatın.",
        "Aylık bordro (bordrolar) → Grupla ve topla (ozetle): departman veya şube bazında maliyet toplamı.",
        "Grafik rapor üret (grafikRapor): Çubuk veya Halka, Koyu neon / Açık baskı, PNG veya PDF → {raporId} üretir.",
        "E-posta (eposta, Kime: Belirli adres, yol: Gmail, raporId: {raporId}) veya Telegram'a yaz (telegram_gonder, raporId: {raporId}) ile iletin.",
        "Not: ozetle sonrası personelId düştüğünden E-posta adımında Kime: Belirli adres seçilmeden akış yayımlanmaz. E-posta her zaman onay ister; Telegram isteğe bağlı olarak “Önce bana sor” ile onaya bağlanabilir.",
      ],
    },
  ];

  return (
    <div className="space-y-4 text-sm leading-relaxed">
      <H>Adım Adım 3 Örnek Senaryo</H>
      <div className="space-y-3">
        {rehberler.map((r) => (
          <div key={r.baslik} className="rounded-lg border bg-card p-4 text-xs">
            <div className="text-sm font-semibold">{r.baslik}</div>
            <p className="mt-0.5 text-muted-foreground">{r.ozet}</p>
            <ol className="mt-2.5 list-decimal space-y-1 pl-5">
              {r.adimlar.map((ad, i) => <li key={i}>{ad}</li>)}
            </ol>
          </div>
        ))}
      </div>

      <H>Hazır Şablonlar ({AKIS_SABLONLARI.length})</H>
      <p className="text-xs text-muted-foreground">
        Bu şablonların tamamı <b>AI &gt; Otomasyon &gt; Şablonlar</b> sekmesinde hazırdır. <b>Kullan</b> ile taslak olarak açıp kendi firma ve kanal seçimlerinize göre uyarlayabilirsiniz.
      </p>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Şablon modülleri">
        <button
          type="button"
          aria-pressed={modul === "hepsi"}
          onClick={() => setModul("hepsi")}
          className={cn("rounded-full border px-3 py-1 text-xs", modul === "hepsi" ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent")}
        >
          Tümü ({AKIS_SABLONLARI.length})
        </button>
        {moduller.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={modul === m}
            onClick={() => setModul(m)}
            className={cn("rounded-full border px-3 py-1 text-xs", modul === m ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent")}
          >
            {MODULLER[m]}
          </button>
        ))}
      </div>

      <div className="space-y-2.5">
        {sablonlar.map((s) => {
          const cikisSay = new Map<string, number>();
          const girisSay = new Map<string, number>();
          for (const e of s.cizim.edges) {
            cikisSay.set(e.source, (cikisSay.get(e.source) ?? 0) + 1);
            girisSay.set(e.target, (girisSay.get(e.target) ?? 0) + 1);
          }
          const dallaniyor = [...cikisSay.values()].some((v) => v > 1) || [...girisSay.values()].some((v) => v > 1);
          const adBul = (id: string) => {
            const node = s.cizim.nodes.find((n) => n.id === id);
            if (!node) return id;
            return node.data.ad || dugumTanimi(node.data.tur)?.ad || node.data.tur;
          };
          const turBul = (id: string) => s.cizim.nodes.find((n) => n.id === id)?.data.tur ?? "elle";
          const kolEtiket = (source: string, handle: string | null | undefined) => {
            if (!handle || handle === "cikis") return null;
            const d = dugumTanimi(turBul(source));
            return d?.cikislar.find((c) => c.kod === handle)?.ad || handle;
          };
          return (
            <article key={s.kod} className="rounded-lg border bg-card p-3.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold">{s.ad}</span>
                <Badge variant="outline" className="text-[10px]">{MODULLER[s.modul]}</Badge>
                {dallaniyor && <Badge variant="secondary" className="text-[10px]">Dallanan akış</Badge>}
                <Kod>{s.kod}</Kod>
              </div>
              <p className="mt-1 text-muted-foreground">{s.aciklama}</p>
              {dallaniyor ? (
                <ul className="mt-2.5 grid gap-1.5 sm:grid-cols-2">
                  {s.cizim.edges.map((e) => {
                    const h = kolEtiket(e.source, e.sourceHandle);
                    return (
                      <li key={e.id} className="flex flex-wrap items-center gap-1 rounded border bg-muted/30 px-2 py-1 text-[11px]">
                        <SimgeKutusu tur={turBul(e.source)} />
                        <span>{adBul(e.source)}</span>
                        {h && <Badge variant="outline" className="px-1 py-0 text-[10px]">{h}</Badge>}
                        <ArrowRight className="size-3 shrink-0 text-muted-foreground" />
                        <SimgeKutusu tur={turBul(e.target)} />
                        <span>{adBul(e.target)}</span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  {s.cizim.nodes.map((n, i) => {
                    const t = dugumTanimi(n.data.tur);
                    return (
                      <span key={n.id} className="inline-flex items-center gap-1">
                        {i > 0 && <ArrowRight className="size-3 text-muted-foreground" />}
                        <span className="inline-flex items-center gap-1 rounded border bg-muted/40 px-1.5 py-0.5 text-[11px]">
                          <SimgeKutusu tur={n.data.tur} />
                          <span>{n.data.ad || t?.ad || n.data.tur}</span>
                        </span>
                      </span>
                    );
                  })}
                </div>
              )}
            </article>
          );
        })}
      </div>

      <div className="flex gap-2 rounded-md border border-sky-500/30 bg-sky-500/5 p-3 text-xs text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0 text-sky-600 dark:text-sky-400" />
        <span>Şablonu açtıktan sonra mutlaka <b>Çalışma alanı, Kanal, Word şablonu veya Bağlantı</b> gibi kendi sisteminize özgü alanları doldurup önce <b>Dene</b> ile sınayın, ardından <b>Yayına al</b>ın.</span>
      </div>
    </div>
  );
}

const SEKMELER: Array<{ kod: Sekme; ad: string; ikon: typeof BookOpen }> = [
  { kod: "genel", ad: "Genel Bakış", ikon: BookOpen },
  { kod: "dugumler", ad: `Tüm Düğümler (${DUGUMLER.length})`, ikon: Layers },
  { kod: "olaylar", ad: "Olaylar ve Tarihler", ikon: Clock },
  { kod: "formuller", ad: "Alanlar ve Formüller", ikon: FunctionSquare },
  { kod: "baglantilar", ad: "Dış Bağlantılar", ikon: Plug2 },
  { kod: "ornekler", ad: "Senaryolar ve Şablonlar", ikon: Sparkles },
];

export default function OtomasyonYardim() {
  const [sekme, setSekme] = useState<Sekme>("genel");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const klavye = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const n = SEKMELER.length;
    let hedef = -1;
    if (e.key === "ArrowRight") hedef = (i + 1) % n;
    else if (e.key === "ArrowLeft") hedef = (i - 1 + n) % n;
    else if (e.key === "Home") hedef = 0;
    else if (e.key === "End") hedef = n - 1;
    if (hedef >= 0) {
      e.preventDefault();
      setSekme(SEKMELER[hedef]!.kod);
      tabRefs.current[hedef]?.focus();
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5 border-b pb-3" role="tablist" aria-label="Otomasyon kılavuz bölümleri">
        {SEKMELER.map(({ kod, ad, ikon: I }, i) => (
          <button
            key={kod}
            ref={(el) => { tabRefs.current[i] = el; }}
            id={`otomasyon-tab-${kod}`}
            type="button"
            role="tab"
            aria-selected={sekme === kod}
            aria-controls={`otomasyon-panel-${kod}`}
            tabIndex={sekme === kod ? 0 : -1}
            onKeyDown={(e) => klavye(e, i)}
            onClick={() => setSekme(kod)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
              sekme === kod
                ? "bg-primary text-primary-foreground shadow-xs"
                : "border bg-card text-muted-foreground hover:bg-accent hover:text-accent-foreground",
            )}
          >
            <I className="size-3.5" />
            {ad}
          </button>
        ))}
      </div>

      <div id={`otomasyon-panel-${sekme}`} role="tabpanel" aria-labelledby={`otomasyon-tab-${sekme}`}>
        {sekme === "genel" ? (
          <GenelBolumu />
        ) : sekme === "dugumler" ? (
          <DugumlerBolumu />
        ) : sekme === "olaylar" ? (
          <OlaylarBolumu />
        ) : sekme === "formuller" ? (
          <FormullerBolumu />
        ) : sekme === "baglantilar" ? (
          <BaglantilarBolumu />
        ) : (
          <OrneklerBolumu />
        )}
      </div>

      <div className="mt-6 flex items-center gap-2 border-t pt-3 text-[11px] text-muted-foreground">
        <GitBranch className="size-3.5" />
        <span>Bu kılavuz doğrudan canlı otomasyon kataloğundan (<Kod>@bordro/db/akis</Kod>) oluşturulur; yeni düğüm, olay veya şablon eklendiğinde otomatik güncellenir.</span>
      </div>
    </div>
  );
}

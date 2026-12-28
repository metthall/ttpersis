/** Ana Sayfa: seçili ayda nerede kalındı, şube/firma durumları, trendler ve hareketler. */
import { KadroOneriUyarisi } from "@/components/KadroOneri";
import { AgCharts } from "ag-charts-react";
import type { AgCartesianChartOptions } from "ag-charts-community";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  BarChart3, Calculator, CalendarClock, CalendarDays, ChevronLeft, ChevronRight,
  FileSpreadsheet, FileText, ShieldAlert, TrendingUp, UserMinus, UserPlus, Users, type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import type { AnaOzet, AnaOzetAyrinti, DenetimKaydi, FirmaAyOzeti } from "../../../shared/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { hataMesaji, tl } from "@/lib/bicim";
import { grafikTemasi, kisaTl } from "@/lib/grafik";
import { cn } from "@/lib/utils";
import { useCalisma } from "../calisma";
import { islemIzni } from "../lib/alan-izin";
import HizliHesap from "./HizliHesap";
import { useVeriTazele } from "@/lib/tazele";

const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const AYLAR_KISA = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const DONEM_ANAHTARI = "bordro.donem";
const DURUM: Record<FirmaAyOzeti["durum"], { ad: string; sinif: string }> = {
  "BAŞLANMADI": { ad: "Başlanmadı", sinif: "bg-muted text-muted-foreground" },
  TASLAK: { ad: "Taslak", sinif: "bg-accent text-accent-foreground" },
  "KISMİ": { ad: "Kısmen kilitli", sinif: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  "KİLİTLİ": { ad: "Kilitli", sinif: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300" },
};
const IZIN_TURU: Record<string, string> = {
  YILLIK: "Yıllık",
  MAZERET: "Mazeret",
  RAPOR: "Rapor",
  "ÜCRETSİZ": "Ücretsiz",
  DEVAMSIZLIK: "Devamsızlık",
};
const TABLO_ADI: Record<string, string> = {
  firma: "Firma", sube: "Şube", personel: "Personel kartı", bordro_satiri: "Bordro satırı", bordro_donemi: "Bordro dönemi",
  izin: "İzin", personel_izni: "İzin", avans: "Avans", icra_dosyasi: "İcra dosyası", odeme_tanimi: "Ödeme tanımı", kesinti_tanimi: "Kesinti tanımı",
  lokasyon: "Lokasyon", cikis_kaydi: "İşten çıkış", personel_belgesi: "Özlük belgesi", belge_sablonu: "Belge şablonu",
};
const ISLEM_ADI: Record<string, string> = { EKLE: "eklendi", "GÜNCELLE": "güncellendi", "SİL": "silindi" };

function buAy() {
  const [yil, ay] = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" }).split("-").map(Number);
  return { yil: yil!, ay: ay! };
}

function tarihKisa(tarih: string): string {
  const p = tarih.slice(0, 10).split("-");
  if (p.length !== 3) return tarih;
  return `${p[2]}.${p[1]}`;
}

export default function AnaSayfa() {
  const { firma, firmaSec, git } = useCalisma();
  const [donem, setDonem] = useState(buAy);
  const [ozet, setOzet] = useState<AnaOzet | null>(null);
  const [ayrinti, setAyrinti] = useState<AnaOzetAyrinti | null>(null);
  const [hesap, setHesap] = useState(false);
  const [kadroOneri, setKadroOneri] = useState(0);
  const [veriSurum, setVeriSurum] = useState(0);
  const [hareketSekme, setHareketSekme] = useState<"giris" | "cikis" | "izin">("giris");
  const [grafikModu, setGrafikModu] = useState<"tutar" | "kisi">("tutar");

  useVeriTazele(() => setVeriSurum((n) => n + 1));
  useEffect(() => {
    window.api["puantaj:kadroOnerileri"]().then((l) => setKadroOneri(l.length), () => setKadroOneri(0));
  }, [veriSurum]);

  useEffect(() => {
    let gecerli = true;
    window.api["ozet:ana"](donem.yil, donem.ay).then(
      (o) => { if (gecerli) setOzet(o); },
      (e) => toast.error(hataMesaji(e)),
    );
    return () => { gecerli = false; };
  }, [donem, veriSurum]);

  useEffect(() => {
    let gecerli = true;
    window.api["ozet:ayrinti"](donem.yil, donem.ay, firma?.id ?? null).then(
      (a) => { if (gecerli) setAyrinti(a); },
      () => { if (gecerli) setAyrinti(null); },
    );
    return () => { gecerli = false; };
  }, [donem, firma?.id, veriSurum]);

  const kaydir = (n: number) => setDonem((d) => {
    const t = d.yil * 12 + d.ay - 1 + n;
    return { yil: Math.floor(t / 12), ay: (t % 12) + 1 };
  });

  /** Bordro ve beyanname ekranları dönemi buradan okur */
  const doneme = (modul: string) => {
    try { localStorage.setItem(DONEM_ANAHTARI, JSON.stringify(donem)); } catch { /* depo yoksa ekran kendi ayını açar */ }
    git(modul);
  };

  const guncel = ozet && ozet.yil === donem.yil && ozet.ay === donem.ay ? ozet : null;
  const guncelAyrinti = ayrinti && ayrinti.yil === donem.yil && ayrinti.ay === donem.ay ? ayrinti : null;
  const firmalar = guncel?.firmalar ?? [];
  const secili = firmalar.find((f) => f.firmaId === firma?.id) ?? null;
  const topla = (a: (f: FirmaAyOzeti) => number) => firmalar.reduce((t, f) => t + a(f), 0);
  const calisanli = firmalar.filter((f) => f.kisi > 0);
  const kilitli = calisanli.filter((f) => f.durum === "KİLİTLİ").length;
  const toplamKisi = topla((f) => f.kisi);
  const toplamKayitli = topla((f) => f.kayitli);
  const toplamGiris = topla((f) => f.giris);
  const toplamCikis = topla((f) => f.cikis);
  const netDegisim = toplamGiris - toplamCikis;
  const toplamIzin = topla((f) => f.izin);
  const toplamAvans = topla((f) => f.avans);
  const toplamIbanEksik = topla((f) => f.ibanEksik);
  const ayAdi = AYLAR[donem.ay - 1]!;

  const dikkat: Array<{ renk: string; baslik: string; aciklama: string; bag: string; git: () => void }> = [];
  if (secili?.ibanEksik) dikkat.push({ renk: "bg-destructive", baslik: `${secili.ibanEksik} kartta IBAN eksik`, aciklama: "Banka listesine giremez", bag: "Personel", git: () => git("personel") });
  if (kadroOneri) dikkat.push({ renk: "bg-warning animate-pulse", baslik: `${kadroOneri} kadro lokasyonu değişikliği onay bekliyor`, aciklama: "Puantajdaki fiili yer kartındaki kadro lokasyonundan farklı", bag: "Norm Kadro", git: () => git("normKadro") });
  if (secili?.izin) dikkat.push({ renk: "bg-warning", baslik: `${secili.izin} izin kaydı bu aya düşüyor`, aciklama: "Prim gününü etkileyen türleri kontrol edin", bag: "İzinler", git: () => git("izin") });
  if (secili?.cikis) dikkat.push({ renk: "bg-warning", baslik: `${secili.cikis} işten çıkış bu ayda`, aciklama: "Kıdem ve ihbar hesabını kontrol edin", bag: "Personel", git: () => git("personel") });
  if (firmalar.length > 1 && toplamIbanEksik > (secili?.ibanEksik ?? 0)) {
    const diger = toplamIbanEksik - (secili?.ibanEksik ?? 0);
    dikkat.push({ renk: "bg-muted-foreground", baslik: `Diğer firmalarda ${diger} IBAN eksik`, aciklama: "Tüm erişilebilir firmalar toplamı", bag: "Firmalar", git: () => git("firmalar") });
  }

  const tutarGosterilebilir = Boolean(guncelAyrinti?.maliyet);
  const aktifGrafikModu = tutarGosterilebilir ? grafikModu : "kisi";

  const grafikSecenekleri = useMemo<AgCartesianChartOptions | null>(() => {
    if (!guncelAyrinti?.trend.length) return null;
    const koyu = document.documentElement.classList.contains("dark");
    const veri = guncelAyrinti.trend.map((t) => ({
      ay: `${AYLAR_KISA[t.ay - 1]} ${String(t.yil).slice(2)}`,
      kisi: t.kisi,
      brut: (t.brutToplamKurus ?? 0) / 100,
      net: (t.netOdenecekKurus ?? 0) / 100,
    }));
    const tutarModu = aktifGrafikModu === "tutar";
    return {
      theme: grafikTemasi(koyu),
      data: veri,
      padding: { top: 8, right: 12, bottom: 4, left: 4 },
      series: tutarModu
        ? [
            { type: "bar" as const, xKey: "ay", yKey: "brut", yName: "Brüt Toplam (TL)", cornerRadius: 4 },
            { type: "bar" as const, xKey: "ay", yKey: "net", yName: "Net Ödenecek (TL)", cornerRadius: 4 },
          ]
        : [
            { type: "bar" as const, xKey: "ay", yKey: "kisi", yName: "Çalışan Personel", cornerRadius: 4 },
          ],
      axes: {
        x: { type: "category" as const, position: "bottom" as const },
        y: {
          type: "number" as const,
          position: "left" as const,
          label: {
            formatter: ({ value }: { value: number }) => tutarModu ? kisaTl(value * 100) : String(Math.round(value)),
          },
        },
      } as AgCartesianChartOptions["axes"],
      legend: { enabled: tutarModu, position: "bottom" as const },
    };
  }, [guncelAyrinti, aktifGrafikModu]);

  const hizliIslemler: Array<{ ikon: LucideIcon; ad: string; tikla: () => void; hizli?: boolean; goster?: boolean }> = [
    { ikon: Users, ad: "Personel", tikla: () => git("personel"), goster: islemIzni("personel.oku") },
    { ikon: CalendarClock, ad: "Puantaj", tikla: () => doneme("puantaj"), goster: islemIzni("puantaj.oku") },
    { ikon: Calculator, ad: "Aylık Bordro", tikla: () => doneme("bordro"), goster: islemIzni("bordro.oku") },
    { ikon: CalendarDays, ad: "İzin ve avans", tikla: () => git("izin"), goster: islemIzni("izin.oku") },
    { ikon: Calculator, ad: "Hızlı hesap", tikla: () => setHesap(true), hizli: true, goster: true },
    { ikon: FileSpreadsheet, ad: "Zirve aktarımı", tikla: () => git("aktarim"), goster: islemIzni("personel.yaz") },
    { ikon: BarChart3, ad: "Rapor Merkezi", tikla: () => git("rapor"), goster: islemIzni("rapor.oku") },
    { ikon: FileText, ad: "Beyannameler", tikla: () => doneme("beyanname"), goster: islemIzni("beyanname.oku") },
  ].filter((x) => x.goster);

  const girisler = guncelAyrinti?.hareketler.girisler ?? [];
  const cikislar = guncelAyrinti?.hareketler.cikislar ?? [];
  const izinler = guncelAyrinti?.hareketler.izinler ?? [];

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-3 p-6">
      <div className="empty:hidden"><KadroOneriUyarisi /></div>

      {/* Üst Başlık ve Dönem Seçici */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight">{ayAdi} {donem.yil}</h1>
            {secili && (
              <span className="rounded-md bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">
                {secili.unvan}
              </span>
            )}
          </div>
          <p className="text-sm text-muted-foreground">Bu ay nerede kaldınız, şube ve bordro durumları, sırada ne var.</p>
        </div>
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="outline" onClick={() => setHesap(true)} className="gap-1.5">
            <Calculator className="size-3.5" /> Hızlı hesap
          </Button>
          <div className="flex gap-1">
            <Button size="sm" variant="outline" onClick={() => kaydir(-1)} aria-label="Önceki ay"><ChevronLeft /></Button>
            <Button size="sm" variant="outline" onClick={() => setDonem(buAy())}>Bu ay</Button>
            <Button size="sm" variant="outline" onClick={() => kaydir(1)} aria-label="Sonraki ay"><ChevronRight /></Button>
          </div>
        </div>
      </div>

      {/* KPI Sayaçları */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Sayac
          ad="Firma / şube"
          deger={`${firmalar.length} / ${topla((f) => f.sube)}`}
          alt={secili ? `Seçili: ${secili.sube} şube` : "Tüm firmalar"}
        />
        <Sayac
          ad="Ayda çalışan personel"
          deger={toplamKisi}
          alt={toplamKisi ? `${toplamKayitli} puantaj kayıtlı (%${Math.round((toplamKayitli / toplamKisi) * 100)})` : "Kayıt yok"}
          oran={toplamKisi ? Math.min(1, toplamKayitli / toplamKisi) : 0}
        />
        <Sayac
          ad="Bu ay giriş / çıkış"
          deger={`${toplamGiris} / ${toplamCikis}`}
          alt={netDegisim === 0 ? "Net değişim yok" : `Net ${netDegisim > 0 ? `+${netDegisim}` : netDegisim} personel`}
        />
        <Sayac
          ad="Kilitlenen firma"
          deger={`${kilitli} / ${calisanli.length}`}
          alt={calisanli.length ? `${calisanli.length - kilitli} firma açık` : "Aktif firma yok"}
          oran={calisanli.length ? kilitli / calisanli.length : 0}
        />
        {guncelAyrinti?.maliyet ? (
          <Sayac
            ad={secili ? "Net ödenecek (seçili)" : "Toplam net ödenecek"}
            deger={`${kisaTl(guncelAyrinti.maliyet.netOdenecekKurus)} ₺`}
            alt={guncelAyrinti.maliyet.kayitSayisi
              ? `Brüt: ${tl(guncelAyrinti.maliyet.brutToplamKurus / 100)} ₺`
              : "Henüz bordro kaydı yok"}
          />
        ) : (
          <Sayac
            ad="İzin / avans kaydı"
            deger={`${toplamIzin} / ${toplamAvans}`}
            alt={toplamIbanEksik ? `${toplamIbanEksik} personelde IBAN eksik` : "IBAN eksiği yok"}
          />
        )}
      </div>

      {/* Ana İçerik Izgarası */}
      <div className="grid items-start gap-3 xl:grid-cols-[1.65fr_1fr]">
        <div className="flex min-w-0 flex-col gap-3">
          {/* Aylık Akış */}
          <Kutu
            baslik={secili ? `Aylık akış · ${secili.unvan}` : "Aylık akış"}
            sag={secili ? `${secili.kayitli} / ${secili.kisi} puantaj · ${DURUM[secili.durum].ad}` : undefined}
          >
            {secili ? (
              <>
                <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
                  <Adim ad="İzin ve avans" alt={`${secili.izin} izin, ${secili.avans} avans`} tikla={() => git("izin")} />
                  <Adim ad="Puantaj" alt={`${secili.kayitli} / ${secili.kisi} kişi kayıtlı`} tikla={() => doneme("puantaj")}
                    durum={secili.durum === "KİLİTLİ" || (secili.kisi > 0 && secili.kayitli >= secili.kisi) ? "tamam" : "sirada"} />
                  <Adim ad="Kontrol ve kilit" alt={DURUM[secili.durum].ad} tikla={() => doneme("bordro")}
                    durum={secili.durum === "KİLİTLİ" ? "tamam" : secili.kisi > 0 && secili.kayitli >= secili.kisi ? "sirada" : undefined} />
                  <Adim ad="Çıktılar" alt="pusula, döküm" tikla={() => doneme("bordro")} />
                  <Adim ad="Beyanname" alt="APHB, MUHSGK" tikla={() => doneme("beyanname")} />
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    <Button size="sm" variant="outline" onClick={() => doneme("puantaj")}>Puantaj tablosu</Button>
                    <Button size="sm" variant="outline" onClick={() => doneme("beyanname")}>Beyannameler</Button>
                  </div>
                  <Button size="sm" onClick={() => doneme("bordro")}>{ayAdi} bordrosunu aç</Button>
                </div>
              </>
            ) : <p className="text-sm text-muted-foreground">Aşağıdan ya da üst çubuktan bir firma seçin.</p>}
          </Kutu>

          {/* Şube Durumları (Seçili Firma) */}
          {secili && guncelAyrinti && guncelAyrinti.subeler.length > 0 && (
            <Kutu baslik={`Şube durumları · ${secili.unvan}`} sag={`${guncelAyrinti.subeler.length} şube`}>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {guncelAyrinti.subeler.map((s) => {
                  const oran = s.kisi ? Math.min(1, s.kayitli / s.kisi) : 0;
                  return (
                    <button
                      key={s.subeId}
                      onClick={() => doneme("bordro")}
                      className="flex flex-col gap-1.5 rounded-lg border px-3 py-2 text-left transition-colors hover:border-ring hover:bg-accent/40"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-medium" title={`${s.kod} - ${s.ad}`}>{s.ad}</span>
                        <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px]", DURUM[s.durum].sinif)}>
                          {DURUM[s.durum].ad}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span>{s.kayitli} / {s.kisi} kişi</span>
                        <span className="tabular">%{Math.round(oran * 100)}</span>
                      </div>
                      <Cubuk oran={oran} />
                    </button>
                  );
                })}
              </div>
            </Kutu>
          )}

          {/* Firmalar Genel Tablosu */}
          <Kutu baslik="Firmalar" sag="satıra tıklayınca o firmaya geçilir">
            {firmalar.length ? (
              <div className="tablo-kutu">
                <table className="tablo">
                  <colgroup>
                    <col />
                    <col className="w-16" />
                    <col className="w-20" />
                    <col className="w-24" />
                    <col className="w-24" />
                    <col className="w-40" />
                    <col className="w-32" />
                  </colgroup>
                  <thead>
                    <tr>
                      <th>Firma</th>
                      <th className="sag">Şube</th>
                      <th className="sag">Personel</th>
                      <th className="orta">Giriş / Çıkış</th>
                      <th className="orta">İzin / Avans</th>
                      <th>Kayıtlı puantaj</th>
                      <th className="orta">Bordro</th>
                    </tr>
                  </thead>
                  <tbody>
                    {firmalar.map((f) => {
                      const oran = f.kisi ? Math.min(1, f.kayitli / f.kisi) : 0;
                      return (
                        <tr key={f.firmaId} data-firma={f.firmaId} onClick={() => firmaSec(f.firmaId)}
                          className={cn("cursor-pointer hover:!bg-accent/60", f.firmaId === firma?.id && "!bg-accent")}>
                          <td title={f.unvan}>
                            <div className="flex items-center gap-1.5">
                              <button className="max-w-full truncate text-left align-middle font-medium" onClick={() => firmaSec(f.firmaId)}>{f.unvan}</button>
                              {f.ibanEksik > 0 && (
                                <span title={`${f.ibanEksik} IBAN eksik`} className="shrink-0 rounded bg-destructive/15 px-1.5 py-0.5 text-[10px] font-semibold text-destructive">
                                  {f.ibanEksik} IBAN
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="sag tabular text-muted-foreground">{f.sube}</td>
                          <td className="sag tabular">{f.kisi}</td>
                          <td className="orta tabular text-xs">
                            <span className={f.giris ? "text-green-600 dark:text-green-400" : "text-muted-foreground"}>+{f.giris}</span>
                            {" / "}
                            <span className={f.cikis ? "text-destructive" : "text-muted-foreground"}>-{f.cikis}</span>
                          </td>
                          <td className="orta tabular text-xs text-muted-foreground">{f.izin} / {f.avans}</td>
                          <td>
                            <span className="flex items-center gap-2">
                              <Cubuk oran={oran} className="min-w-0 flex-1" />
                              <span className="w-9 shrink-0 text-right tabular text-xs">%{Math.round(oran * 100)}</span>
                            </span>
                          </td>
                          <td className="orta"><span className={cn("inline-block rounded-full px-2.5 py-0.5 text-xs", DURUM[f.durum].sinif)}>{DURUM[f.durum].ad}</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : guncel ? (
              <div className="text-sm text-muted-foreground">Henüz firma yok. <Button variant="link" className="px-1" onClick={() => git("firmalar")}>Firma ekle</Button></div>
            ) : <p className="text-sm text-muted-foreground">Yükleniyor…</p>}
          </Kutu>

          {/* Son 6 Aylık Trend Grafiği */}
          {grafikSecenekleri && (
            <Kutu
              baslik={secili ? `Son 6 ay trendi · ${secili.unvan}` : "Son 6 ay trendi · Tüm firmalar"}
              sagNode={
                <div className="flex items-center gap-1 rounded-lg border bg-muted/40 p-0.5 text-xs">
                  {tutarGosterilebilir && (
                    <button
                      onClick={() => setGrafikModu("tutar")}
                      className={cn("rounded-md px-2 py-0.5 transition-colors", aktifGrafikModu === "tutar" ? "bg-background font-medium shadow-xs" : "text-muted-foreground hover:text-foreground")}
                    >
                      Bordro Tutarı
                    </button>
                  )}
                  <button
                    onClick={() => setGrafikModu("kisi")}
                    className={cn("rounded-md px-2 py-0.5 transition-colors", aktifGrafikModu === "kisi" ? "bg-background font-medium shadow-xs" : "text-muted-foreground hover:text-foreground")}
                  >
                    Personel
                  </button>
                </div>
              }
            >
              <div className="h-56 w-full">
                <AgCharts options={grafikSecenekleri} />
              </div>
            </Kutu>
          )}
        </div>

        {/* Sağ Kenar Çubuğu */}
        <div className="flex min-w-0 flex-col gap-3">
          {/* Dikkat İsteyenler */}
          <Kutu baslik="Dikkat isteyenler" sag={secili || dikkat.length ? `${dikkat.length} konu` : undefined}>
            {dikkat.map((d) => (
              <button key={d.baslik} onClick={d.git} className="flex w-full items-center gap-3 border-b py-2 text-left transition-colors hover:bg-accent/30 last:border-0">
                <span className={cn("size-2 shrink-0 rounded-full", d.renk)} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{d.baslik}</span>
                  <span className="block text-xs text-muted-foreground">{d.aciklama}</span>
                </span>
                <span className="shrink-0 text-xs font-semibold text-primary">{d.bag} →</span>
              </button>
            ))}
            {!dikkat.length && (
              <div className="flex items-center gap-2 py-1 text-sm text-muted-foreground">
                <ShieldAlert className="size-4 shrink-0 text-muted-foreground/70" />
                <span>{secili ? "Bu ay için uyarı yok." : "Firma seçilince ayrıntılı uyarılar görünür."}</span>
              </div>
            )}
          </Kutu>

          {/* Bu Ayın Personel Hareketleri */}
          <Kutu
            baslik="Bu ayın hareketleri"
            sagNode={
              <div className="flex items-center gap-1 rounded-lg border bg-muted/40 p-0.5 text-xs">
                <button
                  onClick={() => setHareketSekme("giris")}
                  className={cn("flex items-center gap-1 rounded-md px-2 py-0.5", hareketSekme === "giris" ? "bg-background font-medium shadow-xs" : "text-muted-foreground")}
                >
                  <UserPlus className="size-3" /> Giriş ({girisler.length})
                </button>
                <button
                  onClick={() => setHareketSekme("cikis")}
                  className={cn("flex items-center gap-1 rounded-md px-2 py-0.5", hareketSekme === "cikis" ? "bg-background font-medium shadow-xs" : "text-muted-foreground")}
                >
                  <UserMinus className="size-3" /> Çıkış ({cikislar.length})
                </button>
                <button
                  onClick={() => setHareketSekme("izin")}
                  className={cn("flex items-center gap-1 rounded-md px-2 py-0.5", hareketSekme === "izin" ? "bg-background font-medium shadow-xs" : "text-muted-foreground")}
                >
                  <CalendarDays className="size-3" /> İzin ({izinler.length})
                </button>
              </div>
            }
          >
            {hareketSekme === "giris" && (
              girisler.length ? (
                <div className="divide-y">
                  {girisler.slice(0, 6).map((h) => (
                    <div key={h.id} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                      <div className="min-w-0">
                        <div className="truncate font-medium">{h.adSoyad}</div>
                        <div className="truncate text-xs text-muted-foreground">{h.firmaKisa}{h.subeAd ? ` · ${h.subeAd}` : ""}</div>
                      </div>
                      <span className="shrink-0 rounded bg-green-100 px-1.5 py-0.5 text-xs tabular text-green-800 dark:bg-green-950 dark:text-green-300">
                        {tarihKisa(h.tarih)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : <p className="py-1 text-sm text-muted-foreground">Bu ay işe giriş kaydı yok.</p>
            )}
            {hareketSekme === "cikis" && (
              cikislar.length ? (
                <div className="divide-y">
                  {cikislar.slice(0, 6).map((h) => (
                    <div key={h.id} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                      <div className="min-w-0">
                        <div className="truncate font-medium">{h.adSoyad}</div>
                        <div className="truncate text-xs text-muted-foreground">{h.firmaKisa}{h.subeAd ? ` · ${h.subeAd}` : ""}</div>
                      </div>
                      <span className="shrink-0 rounded bg-destructive/15 px-1.5 py-0.5 text-xs tabular text-destructive">
                        {tarihKisa(h.tarih)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : <p className="py-1 text-sm text-muted-foreground">Bu ay işten çıkış kaydı yok.</p>
            )}
            {hareketSekme === "izin" && (
              izinler.length ? (
                <div className="divide-y">
                  {izinler.slice(0, 6).map((i) => (
                    <div key={i.id} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                      <div className="min-w-0">
                        <div className="truncate font-medium">{i.adSoyad}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          {i.firmaKisa} · {IZIN_TURU[i.tur] ?? i.tur} ({i.gun} gün)
                        </div>
                      </div>
                      <span className="shrink-0 text-xs tabular text-muted-foreground">
                        {tarihKisa(i.baslangic)}–{tarihKisa(i.bitis)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : <p className="py-1 text-sm text-muted-foreground">Bu ay izin kaydı yok.</p>
            )}
            <div className="mt-2 flex justify-end border-t pt-2">
              <button
                onClick={() => git(hareketSekme === "izin" ? "izin" : "personel")}
                className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                <TrendingUp className="size-3" />
                {hareketSekme === "izin" ? "İzin & avans ekranına git" : "Personel listesine git"} →
              </button>
            </div>
          </Kutu>

          {/* Hızlı İşlemler */}
          <Kutu baslik="Hızlı işlemler">
            <div className="grid grid-cols-2 gap-2">
              {hizliIslemler.map((x) => (
                <Islem key={x.ad} ikon={x.ikon} ad={x.ad} tikla={x.tikla} hizli={x.hizli} />
              ))}
            </div>
          </Kutu>

          <SonDegisiklikler />
        </div>
      </div>

      <Dialog open={hesap} onOpenChange={setHesap}>
        <DialogContent aria-describedby={undefined} className="max-h-[90vh] overflow-y-auto p-3 pt-12 sm:max-w-3xl">
          <DialogTitle className="sr-only">Hızlı hesap</DialogTitle>
          <HizliHesap />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Kutu({ baslik, sag, sagNode, children }: { baslik: string; sag?: string; sagNode?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border bg-card px-4 py-3">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="truncate text-sm font-semibold">{baslik}</h2>
        {sagNode ?? (sag && <span className="shrink-0 text-xs text-muted-foreground">{sag}</span>)}
      </div>
      {children}
    </section>
  );
}

function Cubuk({ oran, className }: { oran: number; className?: string }) {
  return (
    <span className={cn("block h-1.5 overflow-hidden rounded-full bg-muted", className)}>
      <span className="block h-full rounded-full bg-primary transition-all" style={{ width: `${oran * 100}%` }} />
    </span>
  );
}

function Sayac({ ad, deger, alt, oran }: { ad: string; deger: string | number; alt?: string; oran?: number }) {
  return (
    <div className="rounded-xl border bg-card px-3.5 py-2.5">
      <div className="text-xs text-muted-foreground">{ad}</div>
      <div className="tabular text-xl font-semibold">{deger}</div>
      {alt && <div className="mt-0.5 truncate text-[11px] text-muted-foreground" title={alt}>{alt}</div>}
      {oran !== undefined && <Cubuk oran={oran} className="mt-1.5" />}
    </div>
  );
}

/** durum verilmeyen adım yalnız kısayoldur (program o adımın yapılıp yapılmadığını izlemiyor). */
function Adim({ ad, alt, durum, tikla }: { ad: string; alt: string; durum?: "tamam" | "sirada"; tikla: () => void }) {
  return (
    <button data-adim onClick={tikla}
      className={cn("rounded-lg border px-3 py-2 text-left transition-colors hover:border-ring",
        durum === "tamam" && "border-green-200 bg-green-50 dark:border-green-900 dark:bg-green-950",
        durum === "sirada" && "border-ring/60 bg-accent")}>
      <span className="block text-primary">{durum === "tamam" ? "✓" : durum === "sirada" ? "●" : "○"}</span>
      <span className="block text-sm font-semibold">{ad}</span>
      <span className="block text-xs text-muted-foreground">{alt}</span>
    </button>
  );
}

function Islem({ ikon: Ikon, ad, tikla, hizli }: { ikon: LucideIcon; ad: string; tikla: () => void; hizli?: boolean }) {
  return (
    <button onClick={tikla} data-hizli-hesap={hizli || undefined} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors hover:border-ring hover:bg-accent/50">
      <Ikon className="size-4 shrink-0 text-primary" /> <span className="truncate">{ad}</span>
    </button>
  );
}

function SonDegisiklikler() {
  const [kayitlar, setKayitlar] = useState<DenetimKaydi[]>([]);
  useEffect(() => {
    if (!islemIzni("denetim.oku")) return;   // izin yoksa çağrı hiç yapılmaz (403 gürültüsü olmasın)
    window.api["denetim:son"](6).then(setKayitlar, () => setKayitlar([]));
  }, []);
  useVeriTazele(() => (islemIzni("denetim.oku") ? window.api["denetim:son"](6).then(setKayitlar) : undefined));
  return (
    <Kutu baslik="Son değişiklikler" sag="denetim izi">
      {kayitlar.map((k) => (
        <div key={k.id} className="flex items-baseline justify-between gap-3 border-b py-1.5 text-sm last:border-0">
          <span className="truncate">
            {TABLO_ADI[k.tablo] ?? k.tablo} #{k.kayit_id} {ISLEM_ADI[k.islem] ?? k.islem}
            {k.kullanici ? <span className="text-xs text-muted-foreground"> · {k.kullanici}</span> : null}
          </span>
          <span className="shrink-0 text-xs tabular text-muted-foreground">{k.zaman.slice(0, 16).replace("T", " ")}</span>
        </div>
      ))}
      {!kayitlar.length && <p className="text-sm text-muted-foreground">Henüz kayıt yok.</p>}
    </Kutu>
  );
}

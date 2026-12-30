/**
 * Beyannameler: SGK Aylık Prim ve Hizmet Belgesi (e-Bildirge V2 XML, şube bazlı) ve MuhSGK özeti + mutabakat.
 * Görünüm: tasarım dosyasındaki Beyannameler alanı (üst şerit, KPI kartları, süzgeç çubuğu, şube kartları, ayrıntı çekmecesi, XML önizleme);
 * stil `beyanname/beyanname.css` içinde, yalnız bu ekranı (`.by-root`) kapsar. Hesap ve XML üretimi değişmedi.
 * Veri aylık bordrodan gelir (kilitli değilse taslak). MuhSGK: GİB e-Beyanname XML'i (MUHSGK_22, ISO-8859-9).
 */
import { useHedefFirmalar } from "@/lib/coklu-firma";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useSagPanel } from "@/components/SagPanel";
import { Activity, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ChevronsDownUp, ChevronsUpDown, Copy, Download, FileCode, FileCode2, Lock, PanelRight, Search, ShieldCheck, TrendingUp, TriangleAlert, Users, X } from "lucide-react";
import { CIKIS_KODLARI } from "@bordro/db/tipler";
import { aphbXml } from "@bordro/db/aphb-xml";
import type { AphbVerisi, Firma, MuhsgkVerisi } from "../../../shared/api";
import { cn } from "@/lib/utils";
import { hataMesaji, tl } from "@/lib/bicim";
import { useCalisma } from "../calisma";
import { useVeriTazele } from "@/lib/tazele";
import type { OkunanDosya } from "@bordro/db/beyanname-karsilastir";
import { Karsilastir } from "./beyanname/Karsilastir";
import "./beyanname/beyanname.css";

const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const DONEM_ANAHTARI = "bordro.donem";

function ilkDonem(): { yil: number; ay: number } {
  try {
    const v = JSON.parse(localStorage.getItem(DONEM_ANAHTARI) ?? "null") as { yil: number; ay: number } | null;
    if (v && v.yil > 2000 && v.ay >= 1 && v.ay <= 12) return v;
  } catch { /* yok */ }
  const t = new Date();
  return { yil: t.getFullYear(), ay: t.getMonth() + 1 };
}

const BELGE: Record<number, string> = { 1: "Tüm sigorta kolları", 2: "SGDP (emekli)", 7: "Çırak" };
const gg = (v: string | null) => (v ? `${v.slice(0, 2)}.${v.slice(2)}` : "");


type Sekme = "aphb" | "liste" | "ozet" | "karsilastir";
type Hizli = "hepsi" | "giris" | "cikis" | "eksik" | "tavan" | "prim";
type Sube = AphbVerisi["subeler"][number];
type Bildirge = Sube["bildirgeler"][number];
type Sigortali = Bildirge["sigortalilar"][number];
interface Parca { firma: Firma; aphb: AphbVerisi; muh: MuhsgkVerisi }
interface Secili { sube: Sube; bildirge: Bildirge; g: Sigortali }
type SonucMap = Record<string, Record<string, unknown> | null>;

const EKSIK_AD: Record<string, string> = { "01": "İstirahat (rapor)", "06": "Kısmi istihdam", "12": "Birden fazla", "15": "Devamsızlık", "21": "Diğer ücretsiz izin" };
const HIZLI: Array<[Hizli, string]> = [["hepsi", "Tümü"], ["giris", "Girişler"], ["cikis", "Çıkışlar"], ["eksik", "Eksik Gün"], ["tavan", "PEK Tavanı"], ["prim", "Prim / İkramiye"]];
const cikisAdi = (k: string | null) => (k ? `Kod ${k}: ${CIKIS_KODLARI.find((x) => x.kod === k)?.ad ?? "Çıkış kodu"}` : "");
const KANUN_AD: Record<string, string> = { "05510": "05510 (5 Puan İndirim)", "06111": "06111 (Genç / Kadın)", "00000": "00000 (Emekli / SGDP)" };
const para = (n: number) => tl(n);
const tireli = <span>–</span>;

const KOLONLAR = [48, 220, 76, 118, 116, 162, 56, 86, 108, 118, 94];

function xmlRenk(ham: string): string {
  const kac = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const sp = (c: string, t: string) => `<span class="${c}">${kac(t)}</span>`;
  let cikti = "";
  let son = 0;
  // Tek geçişte parçalanır (art arda değiştirme, eklenen span etiketlerini yeniden işlerdi)
  for (const m of ham.matchAll(/(<\/?[A-Z0-9_?]+)|(\??\/?>)|([A-Z0-9_]+)=|("[^"]*")/g)) {
    cikti += kac(ham.slice(son, m.index));
    if (m[1]) cikti += sp("by-xml-tag", m[1]);
    else if (m[2]) cikti += sp("by-xml-tag", m[2]);
    else if (m[3]) cikti += sp("by-xml-attr", m[3]) + "=";
    else cikti += sp("by-xml-val", m[4]!);
    son = m.index + m[0].length;
  }
  return cikti + kac(ham.slice(son));
}

/** Şube XML'i içinde bu sigortalının tek `<SIGORTALI .../>` satırı (üretilen dosyayla aynı metin). */
function sigortaliXml(v: AphbVerisi, s: Sube, b: Bildirge, g: Sigortali): string {
  const satirlar = aphbXml(v, s.subeId).split("\n");
  const bas = satirlar.findIndex((x) => x.includes(`<BILDIRGELER BELGETURU="${b.belgeTuru}" KANUN="${b.kanun}">`));
  const i = satirlar.findIndex((x, k) => k > bas && x.trimStart().startsWith(`<SIGORTALI SIRA="${g.sira}"`));
  if (bas < 0 || i < 0) throw new Error("Satır XML içinde bulunamadı");
  return satirlar[i]!.trim();
}

export default function Beyannameler() {
  const { firma } = useCalisma();
  // "Tüm firmalar": her firmanın verisi ayrı okunur; liste birleşik gösterilir, dosyalar firma ve işyeri başına ayrı üretilir
  const hedefler = useHedefFirmalar();
  const [donem, setDonem] = useState(ilkDonem);
  const [parcalar, setParcalar] = useState<Parca[]>([]);
  const [tavanlar, setTavanlar] = useState<Array<[string, number]>>([]);
  const [yukleniyor, setYukleniyor] = useState(false);
  const [sekme, setSekme] = useState<Sekme>("aphb");
  const [dosyalar, setDosyalar] = useState<OkunanDosya[]>([]);
  const [arama, setArama] = useState("");
  const [hizli, setHizli] = useState<Hizli>("hepsi");
  const [kanunSuzgeci, setKanunSuzgeci] = useState("hepsi");
  const [acik, setAcik] = useState<Set<number>>(new Set());
  const [secili, setSecili] = useState<Secili | null>(null);
  // Ayrıntı çekmecesi: görünümü bu ekrana özgü kalır; açık/kapalı tercihi diğer sağ panellerle ortaktır
  const panel = useSagPanel("beyanname", "ayrinti", false, true);
  const cekmeceAcik = !!secili && panel.acik;
  const [sorunlarAcik, setSorunlarAcik] = useState(false);
  const [xmlModal, setXmlModal] = useState<{ subeId: number | null } | null>(null);
  const [sonuclar, setSonuclar] = useState<SonucMap | null>(null);
  const sonucAnahtari = useRef("");

  const yukle = useCallback(async () => {
    if (!hedefler.length) return;
    setYukleniyor(true);
    try {
      const yeni = await Promise.all(hedefler.map(async (f) => {
        const [a, m] = await Promise.all([
          window.api["beyanname:aphb"](f.id, donem.yil, donem.ay),
          window.api["beyanname:muhsgk"](f.id, donem.yil, donem.ay),
        ]);
        return { firma: f, aphb: a, muh: m } satisfies Parca;
      }));
      setParcalar(yeni);
      sonucAnahtari.current = "";
      setSonuclar(null);
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setYukleniyor(false);
    }
  }, [hedefler, donem]);
  useEffect(() => {
    try { localStorage.setItem(DONEM_ANAHTARI, JSON.stringify(donem)); } catch { /* yok */ }
    void yukle();
  }, [yukle, donem]);
  useVeriTazele(yukle);
  useEffect(() => {
    void Promise.resolve(window.api["motor:parametreler"]()).then((p) => {
      setTavanlar(p.setler.map((s) => [s.baslangic, Number(s.sgkTavan)] as [string, number]).sort((x, y) => x[0].localeCompare(y[0])));
    }).catch(() => setTavanlar([]));
  }, []);
  const cokFirma = hedefler.length > 1;
  const aphb = useMemo<AphbVerisi | null>(() => {
    if (!parcalar.length) return null;
    return {
      ...parcalar[0]!.aphb,
      subeler: parcalar.flatMap((p) => p.aphb.subeler),
      uyarilar: parcalar.flatMap((p) => p.aphb.uyarilar.map((u) => (cokFirma ? `${p.firma.kod}: ${u}` : u))),
      durum: parcalar.every((p) => p.aphb.durum === "KİLİTLİ") ? "KİLİTLİ" : "TASLAK",
    };
  }, [parcalar, cokFirma]);
  const aphblar = useMemo(() => parcalar.map((p) => p.aphb), [parcalar]);
  const muhUyarilari = useMemo(() => parcalar.flatMap((p) => p.muh.uyarilar.map((u) => (cokFirma ? `${p.firma.kod}: ${u}` : u))), [parcalar, cokFirma]);
  const muhSgk = useMemo(() => parcalar.flatMap((p) => p.muh.sgk), [parcalar]);
  const muhListeSayisi = parcalar.reduce((t, p) => t + p.muh.liste.satirlar.length, 0);
  /** Şubenin bağlı olduğu firma ve o firmanın verisi (çekmece / XML satırı için) */
  const parcaBul = useCallback((subeId: number) => parcalar.find((p) => p.aphb.subeler.some((x) => x.subeId === subeId)), [parcalar]);
  useEffect(() => { setSecili(null); setAcik(new Set(aphb?.subeler.slice(0, 1).map((s) => s.subeId))); }, [aphb]);

  // Çekmece: işçi/işveren primi için bordro satırlarının mevcut motor sonucu (yeni hesap yapılmaz), ilk açılışta bir kez okunur.
  useEffect(() => {
    if (!secili) return;
    const sf = parcaBul(secili.sube.subeId)?.firma;
    if (!sf) return;
    const anahtar = `${sf.id}-${donem.yil}-${donem.ay}`;
    if (sonucAnahtari.current === anahtar) return;
    sonucAnahtari.current = anahtar;
    void Promise.resolve(window.api["bordro:getir"](sf.id, donem.yil, donem.ay)).then((d) => {
      setSonuclar(Object.fromEntries(d.satirlar.map((s) => [s.anahtar, s.sonuc])));
    }).catch(() => { sonucAnahtari.current = ""; setSonuclar({}); });
  }, [secili, parcaBul, donem]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { if (xmlModal) setXmlModal(null); else if (cekmeceAcik) panel.kapat(); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [xmlModal, cekmeceAcik, panel]);

  const tavan = useMemo(() => {
    const d = `${donem.yil}-${String(donem.ay).padStart(2, "0")}-01`;
    let t: number | null = null;
    for (const [b, v] of tavanlar) if (b <= d) t = v;
    return t;
  }, [tavanlar, donem]);
  const tavanAsti = useCallback((g: Sigortali) => tavan !== null && g.gun > 0 && Number(g.pek) >= (tavan * g.gun) / 30 - 0.005, [tavan]);

  const ozet = useMemo(() => {
    let kisi = 0, gun = 0, pek = 0, tavanKisi = 0, giris = 0, cikis = 0, eksik = 0, tcEksik = 0, nedenEksik = 0, meslekEksik = 0, sicilEksik = 0;
    const sorunlar: string[] = [];
    for (const s of aphb?.subeler ?? []) {
      if (!s.isyeri) { sicilEksik++; sorunlar.push(`Şube ${s.subeKod}: işyeri sicili yok`); }
      for (const b of s.bildirgeler) for (const g of b.sigortalilar) {
        kisi++; gun += g.gun; pek += Number(g.pek);
        if (tavanAsti(g)) tavanKisi++;
        if (g.girisGun) giris++;
        if (g.cikisGun) cikis++;
        if (g.eksikGunSayisi) { eksik++; if (!g.eksikGunNedeni) { nedenEksik++; sorunlar.push(`${s.subeKod} · ${g.ad} ${g.soyad}: eksik gün nedeni yok`); } }
        if (!g.meslekKod) { meslekEksik++; sorunlar.push(`${s.subeKod} · ${g.ad} ${g.soyad}: meslek kodu yok`); }
        if (!g.tckno) tcEksik++;
      }
    }
    for (const u of [...(aphb?.uyarilar ?? []), ...muhUyarilari]) sorunlar.push(u);
    return { kisi, gun, pek, tavanKisi, giris, cikis, eksik, tcEksik, nedenEksik, meslekEksik, sicilEksik, sorunlar };
  }, [aphb, muhUyarilari, tavanAsti]);
  const sgkToplam = useMemo(() => ({
    prim: muhSgk.reduce((t, s) => t + Number(s.toplamPrim), 0),
    istisna: muhSgk.reduce((t, s) => t + Number(s.istisna), 0),
  }), [muhSgk]);
  const kanunlar = useMemo(() => [...new Set((aphb?.subeler ?? []).flatMap((s) => s.bildirgeler.map((b) => b.kanun)))].sort(), [aphb]);

  if (!hedefler.length) return <div className="p-6 text-sm text-muted-foreground">Önce bir firma ekleyin.</div>;

  const ayDegistir = (fark: number) => {
    const t = donem.yil * 12 + (donem.ay - 1) + fark;
    setDonem({ yil: Math.floor(t / 12), ay: (t % 12) + 1 });
  };
  /** Seçili şube ya da (null) tüm şubeler; "Tüm firmalar"da her firma ve işyeri için ayrı dosya */
  const xml = async (subeId: number | null) => {
    try {
      if (subeId === null && cokFirma) {
        const r = await window.api["beyanname:xmlToplu"](hedefler.map((f) => f.id), donem.yil, donem.ay);
        if (!r) return;
        toast.success(`${r.dosyalar.length} XML dosyası oluşturuldu (firma ve işyeri başına ayrı)`);
        for (const u of r.uyarilar) toast.warning(u);
        return;
      }
      const f = subeId !== null ? parcaBul(subeId)?.firma : hedefler[0];
      if (!f) return;
      const yollar = await window.api["beyanname:aphbXml"](f.id, donem.yil, donem.ay, subeId);
      if (yollar?.length) toast.success(`${yollar.length} XML dosyası oluşturuldu`);
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };
  const muhXml = async (f: Firma) => {
    try {
      const r = await window.api["beyanname:muhsgkXml"](f.id, donem.yil, donem.ay);
      if (!r) return;
      toast.success(`${f.kod}: MuhSGK XML dosyası oluşturuldu`);
      for (const u of r.uyarilar) toast.warning(u);
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };
  const kopyala = (metin: string, mesaj: string) => {
    void navigator.clipboard?.writeText(metin).then(() => toast.success(mesaj), () => toast.error("Panoya kopyalanamadı"));
  };

  const hizliSec = (h: Hizli) => { setSekme("aphb"); setHizli((onceki) => (onceki === h ? "hepsi" : h)); };
  const satirGecer = (s: Sube, b: Bildirge, g: Sigortali) => {
    if (kanunSuzgeci !== "hepsi" && b.kanun !== kanunSuzgeci) return false;
    if (hizli === "giris" && !g.girisGun) return false;
    if (hizli === "cikis" && !g.cikisGun) return false;
    if (hizli === "eksik" && !g.eksikGunSayisi) return false;
    if (hizli === "tavan" && !tavanAsti(g)) return false;
    if (hizli === "prim" && !(Number(g.primIkramiye) > 0)) return false;
    const q = arama.trim().toLocaleLowerCase("tr-TR");
    if (q && ![g.ad, g.soyad, String(g.personelId), g.meslekKod ?? "", s.subeKod, s.subeAd].join(" ").toLocaleLowerCase("tr-TR").includes(q)) return false;
    return true;
  };
  const suzuluk = hizli !== "hepsi" || arama.trim() !== "";
  const hepsiAcik = !!aphb?.subeler.length && acik.size === aphb.subeler.length;
  const sicilMetni = (a: Sube) =>
    a.isyeri ? `${a.isyeri.sicil} · kontrol ${String(a.isyeri.kontrolNo).padStart(2, "0")} · aracı ${String(a.isyeri.araciNo).padStart(3, "0")}` : "sicil yok";
  const sorunSayisi = ozet.sorunlar.length;
  const kilitli = aphb?.durum === "KİLİTLİ";

  return (
    <div className="by-root relative flex h-full min-h-0 flex-col overflow-hidden">
      {/* Üst şerit */}
      <div className="by-bg-surface-60 by-border-b flex shrink-0 flex-wrap items-center justify-between gap-2.5 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="by-bg-elevated by-border inline-flex items-center rounded-lg p-0.5 text-xs">
            <button type="button" onClick={() => ayDegistir(-1)} title="Önceki Ay" className="by-text-muted by-hover-text by-hover-bg-subtle rounded p-1 transition-colors"><ChevronLeft className="h-3.5 w-3.5" /></button>
            <span className="by-text px-2 font-semibold">{AYLAR[donem.ay - 1]}</span>
            <span className="by-text-muted opacity-40">|</span>
            <span className="num by-text-2 px-2">{donem.yil}</span>
            <button type="button" onClick={() => ayDegistir(1)} title="Sonraki Ay" className="by-text-muted by-hover-text by-hover-bg-subtle rounded p-1 transition-colors"><ChevronRight className="h-3.5 w-3.5" /></button>
          </div>
          {aphb && (
            <span className={cn("inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium", kilitli ? "by-pill-ro10" : "by-pill-am10")}>
              <Lock className="h-3 w-3" /><span>{kilitli ? "Bordro kilitli" : "Bordro taslak"}</span>
            </span>
          )}
          {yukleniyor && <span className="by-text-muted text-xs">hesaplanıyor…</span>}
          <div className="hidden h-5 w-px md:block" style={{ background: "var(--by-border)" }} />
          <div className="by-bg-elevated by-border inline-flex rounded-lg p-0.5 text-xs font-medium">
            {([["aphb", "e-Bildirge (APHB)"], ["liste", "MuhSGK listesi"], ["ozet", "MuhSGK özeti"], ["karsilastir", "Karşılaştır"]] as Array<[Sekme, string]>).map(([id, ad]) => (
              <button key={id} type="button" onClick={() => setSekme(id)}
                className={cn("rounded-md px-3 py-1 transition-all", sekme === id ? "by-bg-surface by-text by-border font-semibold shadow-sm" : "by-text-muted by-hover-text border border-transparent")}>
                {ad}{id === "liste" && <span className="num ml-0.5 text-[10.5px] opacity-75"> ({muhListeSayisi})</span>}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setSorunlarAcik((x) => !x)} disabled={!aphb}
            title={sorunSayisi ? "Sorunları göster / gizle" : "Eksik veri ya da uyarı yok"}
            className={cn("inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium transition-colors", sorunSayisi ? "by-pill-am10" : "by-pill-em10")}>
            {sorunSayisi ? <TriangleAlert className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            <span>Doğrulama ({sorunSayisi} {sorunSayisi ? "Sorun" : "Hata"})</span>
          </button>
          <button type="button" onClick={panel.degistir} aria-pressed={panel.acik} title="Ayrıntı panelini aç / kapat (Ctrl+J). Kapalıyken satıra basınca açılmaz."
            className={cn("by-hover-bg-subtle inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium transition-colors", panel.otomatik ? "by-text-2" : "by-text-muted")}>
            <PanelRight className="h-3.5 w-3.5" /><span>Panel {panel.otomatik ? "açık" : "kapalı"}</span>
          </button>
          <button type="button" onClick={() => setXmlModal({ subeId: null })} disabled={!aphb?.subeler.length}
            className="by-accent inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold shadow-sm transition-opacity hover:opacity-90 disabled:opacity-50">
            <FileCode2 className="h-3.5 w-3.5" /><span>{cokFirma ? "Tüm firmalar: e-Bildirge + MuhSGK XML" : "Tüm şubeler: e-Bildirge XML"}</span>
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto p-4">
        {sorunlarAcik && !!sorunSayisi && (
          <div className="by-pill-am10 max-h-32 space-y-0.5 overflow-y-auto rounded-xl p-3 text-xs">
            {ozet.sorunlar.map((u, i) => <p key={i} className="flex gap-1.5"><TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" />{u}</p>)}
          </div>
        )}

        {/* KPI şeridi */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="by-bg-surface by-border flex items-start justify-between rounded-xl px-4 py-3">
            <div>
              <div className="by-text-muted text-[11px] font-medium">Toplam Sigortalı & Gün</div>
              <div className="num by-text mt-0.5 text-lg font-bold tracking-tight">{ozet.kisi.toLocaleString("tr-TR")} <span className="font-sans text-xs font-normal by-text-muted">kişi</span></div>
              <div className="num by-text-2 mt-1 text-[11px]">{ozet.gun.toLocaleString("tr-TR")} prim günü · {aphb?.subeler.length ?? 0} şube{cokFirma ? ` · ${parcalar.length} firma` : ""}</div>
            </div>
            <div className="by-bg-elevated by-border by-text-muted rounded-lg p-2"><Users className="h-4 w-4" /></div>
          </div>
          <button type="button" onClick={() => hizliSec("tavan")}
            className={cn("by-bg-surface by-border by-hover-border-am flex items-start justify-between rounded-xl px-4 py-3 text-left transition-colors", hizli === "tavan" && "!border-[rgb(var(--by-am5)/0.6)]")}>
            <div>
              <div className="by-text-muted text-[11px] font-medium">Toplam PEK Matrahı</div>
              <div className="num by-text mt-0.5 text-lg font-bold tracking-tight">{para(ozet.pek)} <span className="font-sans text-xs font-normal by-text-muted">₺</span></div>
              <div className="by-t-am mt-1 flex items-center gap-1 text-[11px]">
                <span className="by-dot-am h-1.5 w-1.5 rounded-full" />
                <span>{tavan === null ? "Tavan bilgisi yok" : <>Tavan aşan: <strong className="num">{ozet.tavanKisi}</strong> kişi ({tl(tavan).replace(",00", "")} ₺)</>}</span>
              </div>
            </div>
            <div className="by-icon-am rounded-lg p-2"><TrendingUp className="h-4 w-4" /></div>
          </button>
          <button type="button" onClick={() => hizliSec("eksik")}
            className={cn("by-bg-surface by-border by-hover-border-strong flex items-start justify-between rounded-xl px-4 py-3 text-left transition-colors", hizli === "eksik" && "!border-[rgb(var(--by-am5)/0.6)]")}>
            <div>
              <div className="by-text-muted text-[11px] font-medium">Hareket & Eksik Gün</div>
              <div className="by-text mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm font-semibold">
                <span className="num inline-flex items-center gap-1"><span className="by-dot-em h-1.5 w-1.5 rounded-full" />{ozet.giris} Giriş</span>
                <span className="num inline-flex items-center gap-1"><span className="by-dot-ro h-1.5 w-1.5 rounded-full" />{ozet.cikis} Çıkış</span>
                <span className="num inline-flex items-center gap-1"><span className="by-dot-am h-1.5 w-1.5 rounded-full" />{ozet.eksik} Eksik</span>
              </div>
              <div className="by-text-muted mt-1.5 text-[11px]">Eksik gün satırlarını filtrelemek için tıkla</div>
            </div>
            <div className="by-bg-elevated by-border by-text-muted rounded-lg p-2"><Activity className="h-4 w-4" /></div>
          </button>
          <div className="by-bg-surface by-border flex items-start justify-between rounded-xl px-4 py-3">
            <div>
              <div className="by-text-muted text-[11px] font-medium">Tahakkuk & Teşvik</div>
              <div className="num by-text mt-0.5 text-lg font-bold tracking-tight">{para(sgkToplam.prim)} <span className="font-sans text-xs font-normal by-text-muted">₺</span></div>
              <div className="num by-t-em mt-1 text-[11px]">Teşvik indirimi: -{para(sgkToplam.istisna)} ₺</div>
            </div>
            <div className="by-icon-em rounded-lg p-2"><ShieldCheck className="h-4 w-4" /></div>
          </div>
        </div>

        <div className="space-y-3.5">
          {sekme === "aphb" && (
            <>
              <div className="by-bg-surface by-border flex flex-wrap items-center justify-between gap-2.5 rounded-xl px-3 py-2.5">
                <div className="flex min-w-[260px] flex-1 flex-wrap items-center gap-2">
                  <div className="relative w-full sm:w-64">
                    <Search className="by-text-muted absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2" />
                    <input type="text" value={arama} onChange={(e) => setArama(e.target.value)} placeholder="Ad soyad, sicil, meslek kodu veya şube..."
                      className="by-input by-bg-canvas by-border by-text w-full rounded-lg py-1.5 pl-8 pr-2.5 text-xs" />
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {HIZLI.map(([id, ad]) => (
                      <button key={id} type="button" onClick={() => setHizli(id)}
                        className={cn("rounded-lg border px-2.5 py-1 text-[11.5px] font-medium transition-colors", hizli === id ? "by-accent border-transparent" : "by-bg-elevated by-border by-text-2 by-hover-text by-hover-bg-subtle")}>{ad}</button>
                    ))}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <select value={kanunSuzgeci} onChange={(e) => setKanunSuzgeci(e.target.value)} className="by-bg-elevated by-border by-text-2 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none">
                    <option value="hepsi">Tüm Kanunlar</option>
                    {kanunlar.map((k) => <option key={k} value={k}>{KANUN_AD[k] ?? k}</option>)}
                  </select>
                  <button type="button" onClick={() => setAcik(hepsiAcik ? new Set() : new Set(aphb?.subeler.map((s) => s.subeId)))} disabled={!aphb?.subeler.length}
                    className="by-bg-elevated by-border by-text-2 by-hover-text by-hover-bg-subtle inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors">
                    {hepsiAcik ? <ChevronsDownUp className="h-3.5 w-3.5" /> : <ChevronsUpDown className="h-3.5 w-3.5" />}<span>{hepsiAcik ? "Tümünü Daralt" : "Tümünü Genişlet"}</span>
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                {aphb && !aphb.subeler.length && <div className="by-bg-surface by-border by-text-muted rounded-xl p-10 text-center text-xs">Bu ay bordrosu olan şube yok.</div>}
                {aphb?.subeler.map((s) => {
                  const gecen = s.bildirgeler.map((b) => ({ b, satirlar: b.sigortalilar.filter((g) => satirGecer(s, b, g)) }));
                  if (suzuluk && !gecen.some((x) => x.satirlar.length)) return null;
                  if (kanunSuzgeci !== "hepsi" && !s.bildirgeler.some((b) => b.kanun === kanunSuzgeci)) return null;
                  const ac = acik.has(s.subeId);
                  const degistir = () => setAcik((o) => { const y = new Set(o); if (!y.delete(s.subeId)) y.add(s.subeId); return y; });
                  return (
                    <section key={s.subeId} className="by-bg-surface by-border overflow-hidden rounded-xl shadow-sm">
                      <div onClick={degistir} className={cn("by-bg-elevated-70 by-hover-bg-elevated flex cursor-pointer flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors", ac ? "by-border-b" : "border-b border-transparent")}>
                        <div className="flex min-w-0 items-start gap-2.5">
                          <div className="by-text-muted mt-0.5">{ac ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              {cokFirma && <span className="by-pill-sk rounded px-1.5 py-0.5 text-[11px] font-semibold">{parcaBul(s.subeId)?.firma.kod}</span>}
                              <span className="by-bg-subtle by-border num by-text rounded px-1.5 py-0.5 text-[11px] font-semibold">{s.subeKod}</span>
                              <h3 className="by-text text-[13.5px] font-semibold tracking-tight">{s.subeAd}</h3>
                              <span className="by-text-muted num hidden text-[11px] sm:inline">{sicilMetni(s)}</span>
                              {s.isyeri && (
                                <button type="button" title="SGK Sicil No Kopyala" onClick={(e) => { e.stopPropagation(); kopyala(s.isyeri!.sicil, `SGK İşyeri No kopyalandı: ${s.isyeri!.sicil}`); }}
                                  className="by-hover-bg-subtle by-text-muted by-hover-text rounded p-1 transition-colors"><Copy className="h-3 w-3" /></button>
                              )}
                            </div>
                            {gecen.map(({ b }) => (
                              <div key={`${b.belgeTuru}-${b.kanun}`} className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                                <span className="by-bg-canvas by-border by-text-2 rounded-md px-2 py-0.5">Belge türü <strong className="num by-text">{String(b.belgeTuru).padStart(2, "0")}</strong> ({BELGE[b.belgeTuru] ?? "?"})</span>
                                <span className={cn("rounded-md px-2 py-0.5", b.kanun === "05510" ? "by-pill-em10" : "by-bg-canvas by-border by-text-2")}>Kanun <strong className="num">{b.kanun}</strong></span>
                                <span className="by-bg-canvas by-border by-text-2 num rounded-md px-2 py-0.5">{b.sigortalilar.length} kişi</span>
                                <span className="by-bg-canvas by-border by-text-2 num rounded-md px-2 py-0.5">{b.toplamGun.toLocaleString("tr-TR")} gün</span>
                                <span className="by-bg-canvas by-border by-text num rounded-md px-2 py-0.5 font-medium">PEK {tl(b.toplamPek)} ₺</span>
                                {b.tahakkuk14857 && (
                                  <span className="by-bg-canvas by-border by-text-2 num rounded-md px-2 py-0.5">Prim {tl(b.tahakkuk14857.prim)} · 5510 indirimi {tl(b.tahakkuk14857.ind5510)} · 4857 indirimi {tl(b.tahakkuk14857.ind4857)} · Ödenecek {tl(b.tahakkuk14857.odenecek)}</span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2" onClick={(e) => e.stopPropagation()}>
                          <button type="button" onClick={() => setXmlModal({ subeId: s.subeId })} disabled={!s.isyeri}
                            className="by-bg-surface by-hover-bg-subtle by-border by-text inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50">
                            <FileCode className="by-text-muted h-3.5 w-3.5" /><span>XML</span>
                          </button>
                        </div>
                      </div>
                      {ac && gecen.map(({ b, satirlar }) => !satirlar.length ? null : (
                        <div key={`${b.belgeTuru}-${b.kanun}`} className="max-h-[540px] overflow-x-auto overflow-y-auto">
                          <table className="sgk-grid text-[12px]">
                            <colgroup>{KOLONLAR.map((w, i) => <col key={i} style={{ width: `${w}px` }} />)}</colgroup>
                            <thead>
                              <tr className="by-text-muted text-[10.5px] font-semibold uppercase tracking-wider">
                                <th className="px-3 py-2 text-center">Sıra</th><th className="px-3 py-2 text-left">Ad Soyad</th><th className="px-2.5 py-2 text-right">Sicil</th>
                                <th className="px-3 py-2 text-right">Ücret</th><th className="px-3 py-2 text-right">Prim / İkramiye</th><th className="px-3 py-2 text-right">PEK Matrahı</th>
                                <th className="px-2 py-2 text-center">Gün</th><th className="px-2.5 py-2 text-center">Giriş</th><th className="px-2.5 py-2 text-center">Çıkış</th>
                                <th className="px-2.5 py-2 text-center">Eksik Gün</th><th className="px-3 py-2 text-right">Meslek</th>
                              </tr>
                            </thead>
                            <tbody>
                              {satirlar.map((g) => {
                                const prim = Number(g.primIkramiye);
                                return (
                                  <tr key={g.anahtar} onClick={() => { setSecili({ sube: s, bildirge: b, g }); panel.satirdan(); }} className="cursor-pointer">
                                    <td className="num by-text-muted px-3 py-2 text-center">{g.sira}</td>
                                    <td className="by-text px-3 py-2 font-medium">{g.ad} {g.soyad}</td>
                                    <td className="num by-text-2 px-2.5 py-2 text-right">{g.personelId}</td>
                                    <td className="num by-text-2 px-3 py-2 text-right">{para(Number(g.pek) - prim)}</td>
                                    <td className={cn("num px-3 py-2 text-right", prim > 0 && "by-t-em font-medium")}>{prim > 0 ? para(prim) : tireli}</td>
                                    <td className="num by-text px-3 py-2 text-right font-semibold">
                                      {tavanAsti(g) && <span className="by-pill-am15 mr-1.5 inline-flex items-center rounded px-1.5 font-sans text-[9.5px] font-semibold tracking-wide">TAVAN</span>}{para(Number(g.pek))}
                                    </td>
                                    <td className={cn("num px-2 py-2 text-center", g.gun < 30 ? "by-t-am font-semibold" : "by-text-2")}>{g.gun}</td>
                                    <td className="px-2.5 py-2 text-center">
                                      {g.girisGun ? <span className="by-pill-em num inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium">+ {gg(g.girisGun)}</span> : tireli}
                                    </td>
                                    <td className="px-2.5 py-2 text-center">
                                      {g.cikisGun ? <span title={cikisAdi(g.istenCikisNedeni)} className="by-pill-ro num inline-flex cursor-help items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium">{gg(g.cikisGun)}{g.istenCikisNedeni ? ` · ${g.istenCikisNedeni}` : ""}</span> : tireli}
                                    </td>
                                    <td className="px-2.5 py-2 text-center">
                                      {g.eksikGunSayisi ? (
                                        <span title={g.eksikGunNedeni ? `Kod ${g.eksikGunNedeni}: ${EKSIK_AD[g.eksikGunNedeni] ?? "Diğer"}` : "Eksik gün nedeni yok"}
                                          className={cn("num inline-flex cursor-help items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium", g.eksikGunNedeni ? "by-pill-am" : "by-pill-ro")}>
                                          {g.eksikGunSayisi} gün · {g.eksikGunNedeni ?? "neden yok"}
                                        </span>
                                      ) : tireli}
                                    </td>
                                    <td className="px-3 py-2 text-right">
                                      <span className={cn("num rounded px-1.5 py-0.5 text-[11px]", g.meslekKod ? "by-bg-subtle by-border by-text-2" : "by-pill-ro")}>{g.meslekKod ?? "yok"}</span>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                            <tfoot>
                              <tr className="text-[11.5px] font-semibold">
                                <td className="num by-text-muted px-3 py-2.5 text-center">Σ</td>
                                <td className="by-text px-3 py-2.5">Şube Toplamı <span className="by-text-muted ml-1 font-normal">({satirlar.length} satır)</span></td>
                                <td className="px-2.5 py-2.5" />
                                <td className="num by-text-2 px-3 py-2.5 text-right">{para(satirlar.reduce((t, g) => t + Number(g.pek) - Number(g.primIkramiye), 0))}</td>
                                <td className="num by-t-em px-3 py-2.5 text-right">{para(satirlar.reduce((t, g) => t + Number(g.primIkramiye), 0))}</td>
                                <td className="num by-text px-3 py-2.5 text-right">{para(satirlar.reduce((t, g) => t + Number(g.pek), 0))}</td>
                                <td className="num by-text px-2 py-2.5 text-center">{satirlar.reduce((t, g) => t + g.gun, 0).toLocaleString("tr-TR")}</td>
                                <td colSpan={4} className="by-text-muted px-3 py-2.5 text-right text-[11px] font-normal">Detay ve XML için herhangi bir satıra tıklayın</td>
                              </tr>
                            </tfoot>
                          </table>
                        </div>
                      ))}
                    </section>
                  );
                })}
              </div>
            </>
          )}

          {sekme === "liste" && (() => {
            const tumSatirlar = parcalar.flatMap((p) => p.muh.liste.satirlar.map((r) => ({ ...r, firmaKod: p.firma.kod })));
            const basliklar = parcalar[0]?.muh.liste.basliklar ?? [];
            const suzulen = tumSatirlar.filter((s) => [s.sube, ...s.alanlar.slice(5, 12)].join(" ").toLocaleLowerCase("tr-TR")
              .includes(arama.trim().toLocaleLowerCase("tr-TR")));
            const sayisal = (i: number) => i === 14 || i === 15 || i === 29 || i > 30;
            return (
              <div className="by-bg-surface by-border overflow-hidden rounded-xl shadow-sm">
                <div className="by-border-b by-bg-elevated-60 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                  <div className="relative w-72">
                    <Search className="by-text-muted absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2" />
                    <input type="text" value={arama} onChange={(e) => setArama(e.target.value)} placeholder="MuhSGK listesinde ara (ad, şube, sicil)..."
                      className="by-input by-bg-canvas by-border by-text w-full rounded-lg py-1.5 pl-8 pr-2.5 text-xs" />
                  </div>
                  <span className="by-text-muted num text-xs">Gösterilen: {suzulen.length} / {tumSatirlar.length} kayıt</span>
                </div>
                {parcalar.some((p) => p.muh.liste.kaynakli) && <div className="by-text-muted by-border-b px-4 py-2 text-[11px]">İşyeri, kimlik ve rapor bilgileri dönem listesinden alındı. Gün ve tutarlar bordrodan hesaplandı.</div>}
                <div className="max-h-[560px] overflow-auto">
                  <table className="sgk-grid sgk-auto text-[12px]">
                    <thead>
                      <tr className="by-text-muted text-[10.5px] font-semibold uppercase tracking-wider">
                        {cokFirma && <th className="px-3 py-2 text-left">Firma</th>}
                        <th className="px-3 py-2 text-left">Şube</th>
                        {basliklar.map((h, i) => <th key={h} className={cn("px-3 py-2", sayisal(i) ? "text-right" : "text-left")}>{h}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {suzulen.map((s) => (
                        <tr key={s.anahtar}>
                          {cokFirma && <td className="by-text px-3 py-2 font-medium">{s.firmaKod}</td>}
                          <td className="by-text px-3 py-2 font-medium">{s.sube}</td>
                          {s.alanlar.map((v, i) => (
                            <td key={i} className={cn("num px-3 py-2", sayisal(i) ? "by-text text-right" : "by-text-2")}>{v != null && sayisal(i) ? tl(v) : v}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

          {sekme === "karsilastir" && <Karsilastir aphblar={aphblar} dosyalar={dosyalar} setDosyalar={setDosyalar} />}

          {sekme === "ozet" && parcalar.map(({ firma: pf, muh }) => (
            <div key={pf.id} className="space-y-2">
            {cokFirma && <h3 className="by-text text-sm font-semibold">{pf.kod} — {pf.unvan}</h3>}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="by-bg-surface by-border flex flex-col overflow-hidden rounded-xl shadow-sm">
                <div className="by-bg-elevated by-border-b flex items-center justify-between px-4 py-3">
                  <h3 className="by-text text-xs font-semibold uppercase tracking-wider">Muhtasar Vergi Bildirimi (GİB)</h3>
                  <span className="by-bg-subtle by-border num by-text-2 rounded px-2 py-0.5 text-[10.5px]">{pf.kod} · {AYLAR[donem.ay - 1]} {donem.yil}</span>
                </div>
                <table className="by-plain w-full text-left text-xs">
                  <thead className="by-bg-elevated-50 by-border-b by-text-muted text-[10.5px] uppercase">
                    <tr><th className="px-4 py-2">Tür Kodu & Açıklama</th><th className="px-4 py-2 text-right">Matrah (₺)</th><th className="px-4 py-2 text-right">Vergi (₺)</th></tr>
                  </thead>
                  <tbody className="by-divide-tr">
                    <tr>
                      <td className="px-4 py-2.5"><span className="by-text font-medium">Ücret Ödemeleri — Gelir Vergisi</span><span className="by-text-muted ml-2">({muh.ucret.kisi} kişi)</span></td>
                      <td className="num by-text-2 px-4 py-2.5 text-right">{tl(muh.ucret.gvMatrahi)}</td>
                      <td className="num by-text px-4 py-2.5 text-right">{tl(muh.ucret.hesaplananGv)}</td>
                    </tr>
                    <tr className="by-row-em">
                      <td className="by-t-em px-4 py-2.5 font-medium">Asgari Ücret GV İstisna Mahsubu</td>
                      <td className="num by-text-muted px-4 py-2.5 text-right">–</td>
                      <td className="num by-t-em px-4 py-2.5 text-right font-semibold">-{tl(muh.ucret.asgariIstisna)}</td>
                    </tr>
                    <tr className="by-bg-elevated-50">
                      <td className="by-text px-4 py-2.5 font-medium">Ödenecek Gelir Vergisi</td>
                      <td className="num by-text-muted px-4 py-2.5 text-right">–</td>
                      <td className="num by-text px-4 py-2.5 text-right font-semibold">{tl(muh.ucret.odenecekGv)}</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5"><span className="by-text font-medium">Damga Vergisi (Ücret)</span></td>
                      <td className="num by-text-2 px-4 py-2.5 text-right">{tl(muh.ucret.gayrisafi)}</td>
                      <td className="num by-text px-4 py-2.5 text-right">{tl(muh.damga.ucretDamgasi)}</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5"><span className="by-text font-medium">Damga Vergisi (Kıdem Tazminatı)</span></td>
                      <td className="num by-text-muted px-4 py-2.5 text-right">–</td>
                      <td className="num by-text px-4 py-2.5 text-right">{tl(muh.damga.kidemDamgasi)}</td>
                    </tr>
                  </tbody>
                  <tfoot className="by-bg-elevated by-border-t-strong text-xs font-bold">
                    <tr>
                      <td className="by-text px-4 py-3">Net Ödenecek Vergi Toplamı <span className="by-text-muted font-normal">(GV + damga)</span></td>
                      <td className="px-4 py-3" />
                      <td className="num by-text px-4 py-3 text-right text-sm">{tl(Number(muh.ucret.odenecekGv) + Number(muh.damga.toplam))} ₺</td>
                    </tr>
                  </tfoot>
                </table>
                <div className="by-border-t grid grid-cols-2 gap-x-6 gap-y-1 px-4 py-3 text-xs sm:grid-cols-4">
                  {([["Çalışan", muh.calisanlar.toplam], ["Asgari ücretli", muh.calisanlar.asgariUcretli], ["Diğer ücretli", muh.calisanlar.diger], ["SGK dışı (yönetim)", muh.calisanlar.sgkKapsamDisi]] as Array<[string, number]>).map(([a, d]) => (
                    <div key={a}><div className="by-text-muted text-[10.5px]">{a}</div><div className="num by-text font-medium">{d}</div></div>
                  ))}
                </div>
              </div>

              <div className="space-y-4">
                <div className="by-bg-surface by-border overflow-hidden rounded-xl shadow-sm">
                  <div className="by-bg-elevated by-border-b flex items-center justify-between px-4 py-3">
                    <h3 className="by-text text-xs font-semibold uppercase tracking-wider">SGK APHB Tahakkuk Özeti</h3>
                    <button type="button" onClick={() => void muhXml(pf)} disabled={!muh.calisanlar.toplam} className="by-accent rounded-md px-2.5 py-1 text-[11px] font-semibold hover:opacity-90 disabled:opacity-50">MuhSGK XML İndir</button>
                  </div>
                  <table className="by-plain w-full text-left text-xs">
                    <thead className="by-bg-elevated-50 by-border-b by-text-muted text-[10.5px] uppercase">
                      <tr><th className="px-4 py-2">Şube</th><th className="px-4 py-2 text-right">Kişi</th><th className="px-4 py-2 text-right">PEK (₺)</th><th className="px-4 py-2 text-right">Ödenecek (₺)</th></tr>
                    </thead>
                    <tbody className="by-divide-tr">
                      {muh.sgk.map((s) => (
                        <tr key={s.subeKod}>
                          <td className="num by-text px-4 py-2.5 font-medium">{s.subeKod} <span className="by-text-muted ml-1 font-sans font-normal">{s.subeAd}</span></td>
                          <td className="num by-text-2 px-4 py-2.5 text-right">{s.kisi}</td>
                          <td className="num by-text-2 px-4 py-2.5 text-right">{tl(s.pek)}</td>
                          <td className="num by-text px-4 py-2.5 text-right font-semibold">{tl(s.odenecek)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="by-bg-surface by-border space-y-2.5 rounded-xl p-4">
                  <div className="by-text text-xs font-semibold uppercase tracking-wider">Beyanname Kontrol Listesi</div>
                  <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                    {([
                      [true, `PEK tavan kontrolü (${ozet.tavanKisi} kişi tavanda)`],
                      [ozet.nedenEksik === 0, ozet.nedenEksik ? `Eksik gün nedeni olmayan: ${ozet.nedenEksik} kişi` : "Eksik gün nedenleri eksiksiz"],
                      [ozet.meslekEksik === 0, ozet.meslekEksik ? `Meslek kodu olmayan: ${ozet.meslekEksik} kişi` : "Meslek kodları eksiksiz"],
                      [ozet.tcEksik === 0 && ozet.sicilEksik === 0, ozet.tcEksik || ozet.sicilEksik ? `TCKN eksik: ${ozet.tcEksik} kişi · sicili eksik şube: ${ozet.sicilEksik}` : "TCKN & SGK işyeri sicili eksiksiz"],
                    ] as Array<[boolean, string]>).map(([tamam, ad]) => (
                      <div key={ad} className="by-bg-elevated by-border by-text-2 flex items-center gap-2 rounded-lg p-2">
                        {tamam ? <CheckCircle2 className="by-t-em h-4 w-4 shrink-0" /> : <TriangleAlert className="by-t-am h-4 w-4 shrink-0" />}<span>{ad}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="by-bg-surface by-border overflow-hidden rounded-xl shadow-sm lg:col-span-2">
                <div className="by-bg-elevated by-border-b px-4 py-3"><h3 className="by-text text-xs font-semibold uppercase tracking-wider">Mutabakat (bordro ↔ beyan)</h3></div>
                <table className="by-plain w-full text-left text-xs">
                  <thead className="by-bg-elevated-50 by-border-b by-text-muted text-[10.5px] uppercase">
                    <tr><th className="px-4 py-2">Kalem</th><th className="px-4 py-2 text-right">Bordro</th><th className="px-4 py-2 text-right">Beyan</th><th className="px-4 py-2 text-right">Fark</th></tr>
                  </thead>
                  <tbody className="by-divide-tr">
                    {muh.mutabakat.map((m) => {
                      const gunMu = m.kalem === "Prim günü";
                      return (
                        <tr key={m.kalem}>
                          <td className="by-text px-4 py-2.5 font-medium">{m.kalem}</td>
                          <td className="num by-text-2 px-4 py-2.5 text-right">{gunMu ? m.bordro : tl(m.bordro)}</td>
                          <td className="num by-text-2 px-4 py-2.5 text-right">{gunMu ? m.beyan : tl(m.beyan)}</td>
                          <td className={cn("num px-4 py-2.5 text-right font-semibold", Number(m.fark) ? "by-t-ro" : "by-text-muted")}>{gunMu ? m.fark : tl(m.fark)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <p className="by-text-muted by-border-t px-4 py-3 text-[11px]">
                  GİB e-Beyanname XML'i (MUHSGK, şema MUHSGK_22): matrah 011/012, çalışan bilgileri ve kişi bazlı SGK + GV satırları.
                  Firma kartında vergi no, vergi dairesi kodu ve telefon gerekir. Yüklemeden önce e-Beyanname programında kontrol edin.
                </p>
              </div>
            </div>
            </div>
          ))}
        </div>
      </div>

      {/* Ayrıntı çekmecesi */}
      <div onClick={() => panel.kapat()} className={cn("fixed inset-0 z-40 bg-black/50 backdrop-blur-[1px]", !cekmeceAcik && "hidden")} />
      <aside className={cn("by-drawer by-bg-surface by-border-l-strong fixed right-0 top-0 z-50 flex h-full w-full select-text flex-col shadow-2xl sm:w-[420px]", cekmeceAcik ? "by-drawer-open" : "by-drawer-closed")}>
        {cekmeceAcik && secili && parcaBul(secili.sube.subeId) && <Cekmece v={parcaBul(secili.sube.subeId)!.aphb} s={secili} tavan={tavan} tavanAsti={tavanAsti(secili.g)} sonuc={sonuclar?.[secili.g.anahtar]} sonucHazir={sonuclar !== null} kapat={() => panel.kapat()} kopyala={kopyala} />}
      </aside>

      {xmlModal && parcalar.length > 0 && <XmlPenceresi parcalar={parcalar} subeId={xmlModal.subeId} kapat={() => setXmlModal(null)} kopyala={kopyala} indir={() => void xml(xmlModal.subeId)} />}
    </div>
  );
}

function Cekmece({ v, s, tavan, tavanAsti, sonuc, sonucHazir, kapat, kopyala }: {
  v: AphbVerisi; s: Secili; tavan: number | null; tavanAsti: boolean; sonuc: Record<string, unknown> | null | undefined; sonucHazir: boolean; kapat: () => void; kopyala: (m: string, ms: string) => void;
}) {
  const { g } = s;
  const pek = Number(g.pek);
  const prim = Number(g.primIkramiye);
  const yuzde = tavan ? Math.min(100, (pek / ((tavan * Math.max(g.gun, 1)) / 30)) * 100) : 0;
  const ham = useMemo(() => { try { return sigortaliXml(v, s.sube, s.bildirge, g); } catch (e) { return `<!-- XML üretilemedi: ${(e as Error).message} -->`; } }, [v, s, g]);
  const m = (a: string) => (sonuc ? Number((sonuc as Record<string, string>)[a] ?? 0) : null);
  const satirlar: Array<[string, number | null, boolean]> = [
    ["SGK İşçi", m("isciSgk"), false], ["İşsizlik İşçi", m("isciIssizlik"), false], ["SGK İşveren", m("isverenSgk"), false],
    ["İşveren İstisnası (Teşvik)", m("isverenIstisna"), true], ["İşsizlik İşveren", m("isverenIssizlik"), false],
  ];
  return (
    <>
      <div className="by-bg-elevated by-border-b flex items-start justify-between gap-3 px-5 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="by-text truncate text-sm font-bold">{g.ad} {g.soyad}</h2>
            <span className="by-bg-subtle by-border num by-text-2 rounded px-1.5 py-0.5 text-[10.5px]">#{g.personelId}</span>
          </div>
          <p className="by-text-muted mt-1 truncate text-[11.5px]">{s.sube.subeKod} {s.sube.subeAd} · Belge {String(s.bildirge.belgeTuru).padStart(2, "0")} / Kanun {s.bildirge.kanun}</p>
        </div>
        <button type="button" onClick={kapat} className="by-text-muted by-hover-text by-hover-bg-subtle rounded-lg p-1.5 transition-colors"><X className="h-4 w-4" /></button>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-5">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="by-bg-elevated by-border by-text-2 rounded-md px-2 py-0.5">ISCO: <strong className={cn("num", g.meslekKod ? "by-text" : "by-t-ro")}>{g.meslekKod ?? "yok"}</strong></span>
          {tavanAsti && <span className="by-pill-am15 rounded-md px-2 py-0.5 font-semibold">PEK Tavanı Aşıldı</span>}
        </div>
        <div className="by-bg-elevated by-border space-y-3 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs">
            <span className="by-text font-semibold">SGK Matrah & Tavan Analizi</span>
            {tavan !== null && <span className="num by-text-muted text-[11px]">%{yuzde.toFixed(1)}</span>}
          </div>
          {tavan !== null && <div className="by-bg-canvas by-border h-2 w-full overflow-hidden rounded-full"><div className={cn("h-full rounded-full", tavanAsti ? "by-bar-am" : "by-bar-em")} style={{ width: `${yuzde}%` }} /></div>}
          <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
            <div><div className="by-text-muted text-[10.5px]">Ücret</div><div className="num by-text font-medium">{para(pek - prim)} ₺</div></div>
            <div><div className="by-text-muted text-[10.5px]">Prim / İkramiye</div><div className="num by-t-em font-medium">{para(prim)} ₺</div></div>
            <div><div className="by-text-muted text-[10.5px]">Toplam PEK</div><div className="num by-text font-bold">{para(pek)} ₺</div></div>
            {tavan !== null && <div><div className="by-text-muted text-[10.5px]">{v.yil} SGK Tavanı</div><div className="num by-text-2">{para(tavan)} ₺</div></div>}
          </div>
        </div>
        <div className="by-border overflow-hidden rounded-xl">
          <div className="by-bg-elevated by-border-b by-text-muted px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wider">İşçi & İşveren Prim Kırılımı</div>
          {sonuc ? (
            <div className="by-divide text-xs">
              {satirlar.map(([ad, d, yesil]) => (
                <div key={ad} className="flex justify-between px-3.5 py-2">
                  <span className={yesil ? "by-t-em" : "by-text-2"}>{ad}</span>
                  <span className={cn("num", yesil ? "by-t-em font-medium" : "by-text")}>{yesil ? "-" : ""}{para(d ?? 0)} ₺</span>
                </div>
              ))}
            </div>
          ) : <p className="by-text-muted px-3.5 py-3 text-xs">{sonucHazir ? "Bu satır için bordro sonucu yok." : "Bordro sonucu okunuyor…"}</p>}
        </div>
        <div className="space-y-1.5">
          <div className="by-text-muted text-[11px] font-semibold uppercase tracking-wider">Ham &lt;SIGORTALI&gt; XML</div>
          <pre className="by-code by-border by-xml-text overflow-x-auto rounded-xl p-3 text-[10.5px] leading-relaxed" dangerouslySetInnerHTML={{ __html: xmlRenk(ham) }} />
        </div>
      </div>
      <div className="by-bg-elevated by-border-t flex items-center justify-between gap-2 px-5 py-3">
        <button type="button" onClick={() => kopyala(ham, `${g.ad} ${g.soyad} <SIGORTALI> XML kopyalandı`)}
          className="by-accent flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-opacity hover:opacity-90"><Copy className="h-3.5 w-3.5" /> &lt;SIGORTALI&gt; XML Kopyala</button>
        <button type="button" onClick={kapat} className="by-bg-surface by-border by-text-2 by-hover-text rounded-lg px-3.5 py-2 text-xs font-medium">Kapat</button>
      </div>
    </>
  );
}

function XmlPenceresi({ parcalar, subeId, kapat, kopyala, indir }: { parcalar: Parca[]; subeId: number | null; kapat: () => void; kopyala: (m: string, ms: string) => void; indir: () => void }) {
  const v = parcalar[0]!.aphb;
  const hedefler = useMemo(() => parcalar.flatMap((p) => p.aphb.subeler.filter((s) => subeId == null || s.subeId === subeId).map((s) => ({ s, v: p.aphb }))), [parcalar, subeId]);
  const metin = useMemo(() => hedefler.map(({ s, v: pv }) => {
    try { return aphbXml(pv, s.subeId); } catch (e) { return `<!-- Şube ${s.subeKod}: ${(e as Error).message} -->\n`; }
  }).join(hedefler.length > 1 ? "\n" : ""), [hedefler]);
  const baslik = subeId == null ? (parcalar.length > 1 ? "Tüm Firmalar — e-Bildirge XML" : "Tüm Şubeler — e-Bildirge XML") : `${hedefler[0]?.s.subeKod} ${hedefler[0]?.s.subeAd} — e-Bildirge XML`;
  const kisi = hedefler.reduce((t, { s }) => t + s.bildirgeler.reduce((a, b) => a + b.sigortalilar.length, 0), 0);
  return (
    <div onClick={kapat} className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]">
      <div onClick={(e) => e.stopPropagation()} className="by-bg-surface by-border-strong flex max-h-[85vh] w-full max-w-3xl select-text flex-col overflow-hidden rounded-2xl shadow-2xl">
        <div className="by-bg-elevated by-border-b flex items-center justify-between gap-3 px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="by-pill-sk rounded-lg p-1.5"><FileCode2 className="h-4 w-4" /></div>
            <div className="min-w-0">
              <h3 className="by-text truncate text-sm font-semibold">{baslik}</h3>
              <p className="num by-text-muted truncate text-[11px]">{hedefler.length} dosya · {kisi} sigortalı · {AYLAR[v.ay - 1]} {v.yil}</p>
            </div>
          </div>
          <button type="button" onClick={kapat} className="by-text-muted by-hover-text by-hover-bg-subtle rounded-lg p-1.5"><X className="h-4 w-4" /></button>
        </div>
        <div className="by-code flex-1 overflow-auto p-4">
          <pre className="by-xml-text whitespace-pre text-[11.5px] leading-relaxed" dangerouslySetInnerHTML={{ __html: xmlRenk(metin) }} />
        </div>
        <div className="by-bg-elevated by-border-t flex items-center justify-between gap-2 px-5 py-3">
          <span className="num by-text-muted text-[11px]">UTF-8 · bordrodan üretilen dosyayla aynı metin</span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => kopyala(metin, "XML içeriği panoya kopyalandı")} className="by-bg-surface by-hover-bg-subtle by-border by-text flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"><Copy className="h-3.5 w-3.5" /> Kopyala</button>
            <button type="button" onClick={indir} className="by-accent flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold hover:opacity-90"><Download className="h-3.5 w-3.5" /> .xml İndir</button>
          </div>
        </div>
      </div>
    </div>
  );
}

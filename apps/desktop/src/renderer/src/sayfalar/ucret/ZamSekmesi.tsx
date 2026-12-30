/**
 * Zam ve sıkışma: gerçek personel kartlarıyla toplu zam önizlemesi. Hesap `@bordro/db/ucret-zam` içindedir ve ekranda anında çalışır;
 * kayıtta sunucu aynı fonksiyonla yeniden hesaplar. Bu sekme ücret değiştirmez, yalnız taslak karar kaydeder.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Save } from "lucide-react";
import { toast } from "sonner";
import { zamHesapla, ZAM_UYARILARI, type UcretKarari, type UcretPersoneli, type ZamGirdisi, type ZamSatiri, type ZamUyarisi } from "@bordro/db/ucret-zam";
import { bantKonumu, bantOrani, HARF_ADI, HARFLER, KONUMLAR, KONUM_ADI, ORNEK_MATRIS, type ZamMatrisi } from "@bordro/db/ucret-bant";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { islemIzni } from "@/lib/alan-izin";
import { hataMesaji, tl } from "@/lib/bicim";
import { metindenKurus } from "@/lib/dogrulama";
import { useVeriTazele } from "@/lib/tazele";
import { cn } from "@/lib/utils";
import { useCalisma } from "../../calisma";
import { useSaltOkunur } from "../../uygulama";
import { BilgiSeridi, DurumRozeti, FiltreCubugu, KpiKart, OrnekTablo, type RozetTon } from "../yanhaklar/YanHaklarOrtak";

const SAYFA = 200;
const TON: Record<ZamUyarisi, RozetTon> = {
  UCRET_YOK: "tehlike", TABAN_ALTI: "tehlike", DUSUS: "tehlike", SIKISMA: "uyari", YENIDEN_DUSUK: "uyari", SON_KARAR: "uyari", COK_KART: "notr",
  TABANA_CEKILDI: "bilgi", SIKISMA_DUZELTILDI: "yesil", KISMI: "notr", KISMI_BANT: "notr", TABAN_DISI: "notr",
  NOT_YOK: "uyari", BANT_YOK: "notr", BANT_ALTI: "uyari", BANT_USTU: "bilgi",
};
const SUZGECLER = Object.keys(ZAM_UYARILARI) as ZamUyarisi[];
export const kurusTl = (k: number): string => tl(k / 100);
/** "42.966,00" → 4296600; boş ya da geçersizse null. Virgülsüz "42.966" binlik ayırıcı sayılır (ortak çevirici onu 42,97 TL okurdu). */
export const kurusOku = (m: string): number | null => {
  const t = m.trim();
  if (!t) return null;
  try { const k = metindenKurus(/^\d{1,3}(\.\d{3})+$/.test(t) ? `${t},00` : t); return k > 0 ? k : null; } catch { return null; }
};
export const oranOku = (m: string): string | null => { const s = m.trim().replace(",", "."); return /^\d{1,3}(\.\d{1,2})?$/.test(s) ? s : null; };
export const sonrakiAy = (): string => { const [y, a] = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" }).split("-").map(Number) as [number, number]; return a === 12 ? `${y + 1}-01` : `${y}-${String(a + 1).padStart(2, "0")}`; };
const secenekler = (l: (string | null)[]): string[] => [...new Map(l.filter((x): x is string => !!x?.trim()).map((x) => [x.trim().toLocaleUpperCase("tr"), x.trim()])).values()].sort((a, b) => a.localeCompare(b, "tr"));
const sec = "h-7 max-w-44 rounded-md border bg-background px-2 text-xs";

export function ZamSekmesi({ taslak, kaydedildi, yeniKarar }: { taslak: UcretKarari | null; kaydedildi: () => void; yeniKarar: () => void }) {
  const { firma } = useCalisma();
  const saltOkunur = useSaltOkunur();
  const ilk = taslak?.girdi;
  const [ad, setAd] = useState(taslak?.ad ?? "");
  const [ay, setAy] = useState(ilk?.ayar.yururluk.slice(0, 7) ?? sonrakiAy());
  const [oran, setOran] = useState(ilk?.ayar.oran.replace(".", ",") ?? "");
  const [net, setNet] = useState(ilk ? kurusTl(ilk.ayar.tabanNetKurus) : "");
  const [brut, setBrut] = useState(ilk ? kurusTl(ilk.ayar.tabanBrutKurus) : "");
  const [tamTl, setTamTl] = useState(ilk?.ayar.tamTl ?? false);
  const [esik, setEsik] = useState(String(ilk?.ayar.sikismaYuzde ?? 10));
  const [kidem, setKidem] = useState(String(ilk?.ayar.kidemAy ?? 12));
  const [duzelt, setDuzelt] = useState(ilk?.ayar.sikismaDuzelt ?? false);
  const [departman, setDepartman] = useState(ilk?.kapsam.departman ?? "");
  const [gorev, setGorev] = useState(ilk?.kapsam.gorev ?? "");
  const [elle, setElle] = useState<Record<string, number>>(ilk?.elle ?? {});
  const [haric, setHaric] = useState<Set<number>>(() => new Set(ilk?.haric ?? []));
  /** Ekranda yazılan metinler; geçerliyse hesaba girer. */
  const [tablo, setTablo] = useState<ZamMatrisi>(() => structuredClone(ilk?.ayar.matris ?? ORNEK_MATRIS));
  /** Yöntem ayrı tutulur: tek orana geçip dönünce yazılan tablo kaybolmaz. */
  const [nota, setNota] = useState(!!ilk?.ayar.matris);
  const matris = nota ? tablo : null;
  const [dagilim, setDagilim] = useState<"" | "firma" | "departman" | "gorev">("");
  const [veri, setVeri] = useState<UcretPersoneli | null>(null);
  const [ara, setAra] = useState("");
  const [uyari, setUyari] = useState<ZamUyarisi | null>(null);
  const [sinir, setSinir] = useState(SAYFA);
  const [mesgul, setMesgul] = useState(false);

  const yururluk = `${ay}-01`;
  const yukle = useCallback(async () => {
    if (!/^20\d{2}-\d{2}$/.test(ay)) return;
    const v = await window.api["ucret:personel"](`${ay}-01`);
    setVeri(v);
    if (v.taban) { const t = v.taban; setNet((x) => x || kurusTl(t.netKurus)); setBrut((x) => x || kurusTl(t.brutKurus)); }
  }, [ay]);
  useEffect(() => { yukle().catch((e) => toast.error(hataMesaji(e))); }, [yukle]);
  useVeriTazele(yukle);

  const oranS = oranOku(oran), netK = kurusOku(net), brutK = kurusOku(brut);
  const matrisS = useMemo(() => {
    if (!matris) return null;
    const m = structuredClone(matris);
    for (const h of HARFLER) for (const k of KONUMLAR) { const o = oranOku(m[h][k]); if (o === null) return undefined; m[h][k] = o; }
    return m;
  }, [matris]);
  // Bir hücre boşken önizleme sessizce tek orana dönmesin: son geçerli tablo kullanılır, kayıt kapalı kalır.
  const sonTablo = useRef<ZamMatrisi | null>(ilk?.ayar.matris ?? ORNEK_MATRIS);
  if (matrisS) sonTablo.current = matrisS;
  const hesapTablosu = matrisS === undefined ? sonTablo.current : matrisS;
  const girdi = useMemo<ZamGirdisi>(() => ({
    ayar: {
      yururluk, oran: oranS ?? "0", tabanNetKurus: netK ?? 0, tabanBrutKurus: brutK ?? 0, tamTl, sikismaDuzelt: duzelt, ...(hesapTablosu ? { matris: hesapTablosu } : {}),
      sikismaYuzde: Math.min(100, Math.max(0, Math.trunc(Number(esik) || 0))), kidemAy: Math.min(120, Math.max(1, Math.trunc(Number(kidem) || 12))),
    },
    kapsam: { firmaId: firma?.id ?? null, departman: departman || null, gorev: gorev || null }, elle, haric: [...haric],
  }), [yururluk, oranS, netK, brutK, tamTl, duzelt, esik, kidem, hesapTablosu, firma, departman, gorev, elle, haric]);
  const sonuc = useMemo(() => (veri ? zamHesapla(veri.kisiler, girdi) : null), [veri, girdi]);
  const sayilar = useMemo(() => {
    const m = new Map<ZamUyarisi, number>();
    for (const s of sonuc?.satirlar ?? []) for (const u of s.uyarilar) m.set(u, (m.get(u) ?? 0) + 1);
    return m;
  }, [sonuc]);
  const gorunen = useMemo(() => {
    const q = ara.trim().toLocaleLowerCase("tr");
    return (sonuc?.satirlar ?? []).filter((s) => (!uyari || s.uyarilar.includes(uyari))
      && (!q || `${s.kisi.ad} ${s.kisi.soyad} ${s.kisi.sicilNo ?? ""} ${s.kisi.gorev ?? ""} ${s.kisi.lokasyonAd ?? ""}`.toLocaleLowerCase("tr").includes(q)));
  }, [sonuc, ara, uyari]);

  if (!veri || !sonuc) return <div className="p-4 text-sm text-muted-foreground">Yükleniyor…</div>;
  const firmadakiler = veri.kisiler.filter((k) => !firma || k.firmaId === firma.id);
  const eksik = [!oranS && (matris ? "notu olmayanlar için zam oranı" : "zam oranı"), matrisS === undefined && "tablodaki oranlar", !netK && "net asgari ücret", !brutK && "brüt asgari ücret"].filter(Boolean).join(", ");
  const hatali = netK && brutK && netK >= brutK ? "Net asgari ücret brütten küçük olmalı." : null;
  const { NET: tn, "BRÜT": tb } = sonuc.toplam;
  const degisen = sonuc.satirlar.filter((s) => !s.haric && s.farkKurus !== 0).length;

  const oranYaz = (t: { eskiAylik: number; fark: number }): string => (t.eskiAylik ? `%${((t.fark / t.eskiAylik) * 100).toFixed(1).replace(".", ",")}` : "%0");
  const matrisYaz = (h: keyof ZamMatrisi, k: keyof ZamMatrisi["A"], v: string) => setTablo((m) => ({ ...m, [h]: { ...m[h], [k]: v } }));
  const dagilimSatirlari = (() => {
    if (!dagilim) return [];
    const m = new Map<string, { ad: string; kisi: number; net: number; netFark: number; brut: number; brutFark: number }>();
    for (const s of sonuc.satirlar) {
      if (s.haric) continue;
      const etiket = (dagilim === "firma" ? s.kisi.firmaKod : dagilim === "departman" ? s.kisi.departman : s.kisi.gorev)?.trim() || "Yazılmamış", a = etiket.toLocaleUpperCase("tr");
      const x = m.get(a) ?? { ad: etiket, kisi: 0, net: 0, netFark: 0, brut: 0, brutFark: 0 };
      x.kisi++;
      if (s.kisi.tahakkukSekli === "NET") { x.net += s.yeniAylik; x.netFark += s.yeniAylik - s.eskiAylik; } else { x.brut += s.yeniAylik; x.brutFark += s.yeniAylik - s.eskiAylik; }
      m.set(a, x);
    }
    return [...m.values()].sort((a, b) => b.netFark + b.brutFark - a.netFark - a.brutFark);
  })();
  const elleYaz = (s: ZamSatiri, metin: string) => {
    const k = metin.trim() ? kurusOku(metin) : null, id = String(s.kisi.personelId);
    if (metin.trim() && k === null) { toast.error(`Geçersiz tutar: ${metin}`); return false; }
    if (k !== null && k === s.yeniKurus) return true;
    setElle((e) => { const y = { ...e }; if (k === null) delete y[id]; else y[id] = k; return y; });
    return true;
  };
  const haricYaz = (idler: number[], disarida: boolean) => setHaric((h) => { const y = new Set(h); for (const id of idler) if (disarida) y.add(id); else y.delete(id); return y; });
  const kaydet = async () => {
    setMesgul(true);
    try {
      await window.api["ucret:kararKaydet"](ad.trim() || `${ay.slice(5)}.${ay.slice(0, 4)} zammı`, girdi, taslak?.id, taslak?.surum);
      toast.success("Taslak kaydedildi. Ücretler, siz Kararlar sekmesinde onaylayana kadar değişmez.");
      kaydedildi();
    } catch (e) { toast.error(hataMesaji(e)); } finally { setMesgul(false); }
  };

  return (
    <>
      <FiltreCubugu>
        <label className="flex items-center gap-1">Yürürlük <Input type="month" className="h-7 w-40 text-xs" value={ay} onChange={(e) => { if (e.target.value) setAy(e.target.value); }} /></label>
        {(islemIzni("kariyer.oku") || matris) && <select aria-label="Zam yöntemi" className={cn(sec, "max-w-none")} value={matris ? "not" : "tek"} onChange={(e) => setNota(e.target.value === "not")}><option value="tek">Herkese tek oran</option><option value="not">Performans notuna göre</option></select>}
        <label className="flex items-center gap-1">{matris ? "Notu olmayana %" : "Zam %"} <Input className="h-7 w-16 text-right text-xs tabular" inputMode="decimal" value={oran} onChange={(e) => setOran(e.target.value)} aria-invalid={!!oran && !oranS} /></label>
        <label className="flex items-center gap-1">Yeni asgari net <Input className="h-7 w-28 text-right text-xs tabular" inputMode="decimal" value={net} onChange={(e) => setNet(e.target.value)} aria-invalid={!!net && !netK} /></label>
        <label className="flex items-center gap-1">brüt <Input className="h-7 w-28 text-right text-xs tabular" inputMode="decimal" value={brut} onChange={(e) => setBrut(e.target.value)} aria-invalid={!!brut && !brutK} /></label>
        <label className="flex items-center gap-1" title="Kıdemlinin yeni ücreti asgari ücretten en az bu kadar yüksek değilse sıkışmış sayılır">Sıkışma eşiği % <Input type="number" min={0} max={100} className="h-7 w-16 text-right text-xs" value={esik} onChange={(e) => setEsik(e.target.value)} /></label>
        <label className="flex items-center gap-1">Kıdemli: en az <Input type="number" min={1} max={120} className="h-7 w-16 text-right text-xs" value={kidem} onChange={(e) => setKidem(e.target.value)} /> ay</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={duzelt} onChange={(e) => setDuzelt(e.target.checked)} /> Sıkışanları eşiğe çıkar</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={tamTl} onChange={(e) => setTamTl(e.target.checked)} /> Tam TL'ye yuvarla</label>
      </FiltreCubugu>
      {matris && (
        <div className="flex flex-wrap items-start gap-4 rounded-lg border bg-card px-3 py-2 text-xs">
          <table className="tabular">
            <thead><tr><th className="pr-3 text-left font-medium">{Number(ay.slice(0, 4)) - 1} notu</th>{KONUMLAR.map((k) => <th key={k} className="px-1 text-left font-medium">{KONUM_ADI[k]} %</th>)}<th className="pl-3 text-right font-medium">Kişi</th></tr></thead>
            <tbody>{HARFLER.map((h) => (
              <tr key={h}><td className="pr-3">{h}: {HARF_ADI[h]}</td>
                {KONUMLAR.map((k) => <td key={k} className="p-1"><Input className="h-7 w-20 text-right text-xs tabular" inputMode="decimal" aria-label={`${h} notu, ${KONUM_ADI[k]}`} value={matris[h][k]} aria-invalid={oranOku(matris[h][k]) === null} onChange={(e) => matrisYaz(h, k, e.target.value)} /></td>)}
                <td className="pl-3 text-right text-muted-foreground">{sonuc.satirlar.filter((s) => s.kisi.harf === h).length}</td></tr>))}
            </tbody>
          </table>
          <div className="max-w-md space-y-1 text-muted-foreground">
            <p>Ortalama artış: <b className="text-foreground">net {oranYaz(tn)}{tb.kisi ? `, brüt ${oranYaz(tb)}` : ""}</b></p>
            <p>Bandın yeri, zamdan önceki ücret ve o gün geçerli bantla bulunur. Bandı olmayan ve kısmi süreli çalışan kişi orta sütunun oranını alır. Asgari ücret tabanı herkese uygulanır.</p>
            <p>Tablodaki ilk oranlar araştırma raporunun örneğidir; kendi oranlarınızı yazın. Notlar Personel &gt; Kariyer ve Yedekleme ekranında girilir.</p>
          </div>
        </div>
      )}
      {(eksik || hatali) && <BilgiSeridi>{hatali ?? `Girilmesi gereken: ${eksik}. Asgari ücret girilmeden taban ve sıkışma denetlenmez.${matrisS === undefined ? " Aşağıdaki tutarlar son geçerli tabloyla hesaplandı." : ""}`}</BilgiSeridi>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiKart etiket="Net ücretliler, aylık artış" deger={`${kurusTl(tn.fark)} ₺`} alt={`${tn.kisi} kişi · ${kurusTl(tn.eskiAylik)} → ${kurusTl(tn.yeniAylik)}`} />
        <KpiKart etiket="Brüt ücretliler, aylık artış" deger={`${kurusTl(tb.fark)} ₺`} alt={`${tb.kisi} kişi · ${kurusTl(tb.eskiAylik)} → ${kurusTl(tb.yeniAylik)}`} />
        <KpiKart etiket="Sıkışan kıdemli" deger={String(sayilar.get("SIKISMA") ?? 0)} ton={sayilar.get("SIKISMA") ? "uyari" : "normal"}
          alt={`Eşiğe çıkarmak ayda: net ${kurusTl(tn.sikismaFarki)} ₺${tb.sikismaFarki ? `, brüt ${kurusTl(tb.sikismaFarki)} ₺` : ""}`} />
        <KpiKart etiket="Asgari ücretin altında kalan" deger={String(sayilar.get("TABAN_ALTI") ?? 0)} ton={sayilar.get("TABAN_ALTI") ? "tehlike" : "normal"} alt={`${sayilar.get("TABANA_CEKILDI") ?? 0} kişi asgari ücrete çekildi`} />
      </div>

      <FiltreCubugu>
        <Input className="h-7 w-64 text-xs" placeholder="Ad, sicil, görev, lokasyon ara" value={ara} onChange={(e) => { setAra(e.target.value); setSinir(SAYFA); }} />
        <select aria-label="Dağılım" className={cn(sec, "max-w-none")} value={dagilim} onChange={(e) => setDagilim(e.target.value as typeof dagilim)}><option value="">Dağılım gösterme</option><option value="firma">Firmaya göre dağılım</option><option value="departman">Departmana göre dağılım</option><option value="gorev">Göreve göre dağılım</option></select>
        <span className="text-muted-foreground">Kapsam:</span>
        <span className="font-medium">{firma ? firma.kod : "Tüm firmalar"}</span>
        <select aria-label="Departman" className={sec} value={departman} onChange={(e) => setDepartman(e.target.value)}><option value="">Tüm departmanlar</option>{secenekler([...firmadakiler.map((k) => k.departman), departman]).map((d) => <option key={d}>{d}</option>)}</select>
        <select aria-label="Görev" className={sec} value={gorev} onChange={(e) => setGorev(e.target.value)}><option value="">Tüm görevler</option>{secenekler([...firmadakiler.map((k) => k.gorev), gorev]).map((d) => <option key={d}>{d}</option>)}</select>
        {SUZGECLER.filter((u) => sayilar.get(u) || u === uyari).map((u) => (
          <button key={u} type="button" onClick={() => { setUyari(uyari === u ? null : u); setSinir(SAYFA); }} className={cn("rounded-md border px-2 py-0.5", uyari === u && "border-primary bg-primary/10 text-primary")}>{ZAM_UYARILARI[u]} {sayilar.get(u) ?? 0}</button>
        ))}
      </FiltreCubugu>

      {dagilim && (
        <div className="flex max-h-72 shrink-0 flex-col">
          <OrnekTablo baslik="Zammın dağılımı (aylık, hariç tutulanlar dışında)" basliklar={[{ ad: dagilim === "firma" ? "Firma" : dagilim === "departman" ? "Departman" : "Görev" }, { ad: "Kişi", sag: true }, { ad: "Net toplam (₺)", sag: true }, { ad: "Net artış (₺)", sag: true }, { ad: "Brüt toplam (₺)", sag: true }, { ad: "Brüt artış (₺)", sag: true }, { ad: "12 aylık artış, net · brüt (₺)", sag: true }]}>
            {dagilimSatirlari.map((x) => (
              <tr key={x.ad} className="hover:bg-accent/40"><td className="px-3 py-1.5 font-medium">{x.ad}</td>{[x.kisi, x.net, x.netFark, x.brut, x.brutFark].map((v, i) => <td key={i} className="px-3 py-1.5 text-right tabular">{i ? kurusTl(v) : v}</td>)}
                <td className="px-3 py-1.5 text-right tabular text-muted-foreground">{kurusTl(x.netFark * 12)}{x.brutFark ? ` · ${kurusTl(x.brutFark * 12)}` : ""}</td></tr>
            ))}
          </OrnekTablo>
        </div>
      )}

      <div className="flex max-h-[75vh] shrink-0 flex-col">
      <OrnekTablo
        baslik="Zam önizlemesi"
        basliklar={[{ ad: "Dahil" }, { ad: "Personel" }, { ad: "Firma" }, { ad: "Görev" }, { ad: "Lokasyon" }, { ad: "Kıdem", sag: true }, ...(matris ? [{ ad: "Not" }, { ad: "Bant" }] : []), { ad: "Biçim" }, { ad: "Şimdi (₺)", sag: true }, { ad: "Yeni (₺)", sag: true }, { ad: "Artış", sag: true }, { ad: "Asgariden", sag: true }, { ad: "Uyarı" }]}
        altBilgi={<><span>{gorunen.length} kişi listede, {degisen} kişinin ücreti değişiyor</span>{gorunen.length > sinir && <Button size="sm" variant="ghost" className="h-6 text-xs" onClick={() => setSinir((x) => x + SAYFA)}>Daha fazla göster ({gorunen.length - sinir})</Button>}
          {!saltOkunur && (ara || uyari) && <><Button size="sm" variant="ghost" className="h-6 text-xs" onClick={() => haricYaz(gorunen.map((s) => s.kisi.personelId), true)}>Listedekileri hariç tut</Button><Button size="sm" variant="ghost" className="h-6 text-xs" onClick={() => haricYaz(gorunen.map((s) => s.kisi.personelId), false)}>Listedekileri dahil et</Button></>}</>}
      >
        {gorunen.slice(0, sinir).map((s) => (
          <tr key={s.kisi.personelId} className={cn("hover:bg-accent/40", s.haric && "opacity-55")}>
            <td className="px-3 py-1.5"><input type="checkbox" aria-label={`${s.kisi.ad} ${s.kisi.soyad} dahil`} disabled={saltOkunur || s.eskiKurus <= 0} checked={!s.haric} onChange={(e) => haricYaz([s.kisi.personelId], !e.target.checked)} /></td>
            <td className="px-3 py-1.5 font-medium">{s.kisi.ad} {s.kisi.soyad}</td>
            <td className="px-3 py-1.5 text-muted-foreground">{s.kisi.firmaKod}</td>
            <td className="px-3 py-1.5">{s.kisi.gorev ?? "—"}</td>
            <td className="px-3 py-1.5 text-muted-foreground">{s.kisi.lokasyonAd ?? s.kisi.subeAd ?? "—"}</td>
            <td className="px-3 py-1.5 text-right tabular">{s.kidemAy < 12 ? `${s.kidemAy} ay` : `${Math.floor(s.kidemAy / 12)} yıl${s.kidemAy % 12 ? ` ${s.kidemAy % 12} ay` : ""}`}</td>
            {matris && <><td className="px-3 py-1.5 font-medium">{s.kisi.harf ?? "—"}</td>
              <td className="px-3 py-1.5 text-muted-foreground">{s.kisi.kademeKod ?? "—"}{s.kisi.bantOnce && s.eskiKurus > 0 && s.kisi.sozlesme !== "KISMİ SÜRELİ" ? ` · ${bantOrani(s.eskiAylik, s.kisi.bantOnce).toLocaleString("tr-TR")} ${{ ALT: "alt", ORTA: "orta", UST: "üst" }[bantKonumu(s.eskiAylik, s.kisi.bantOnce)]}` : ""}</td></>}
            <td className="px-3 py-1.5">{s.kisi.tahakkukSekli === "NET" ? "Net" : "Brüt"}{s.kisi.ucretSekli === "GÜNLÜK" ? ", günlük" : ""}{s.yeniTipi === "ASGARİ" ? ", asgari" : ""}</td>
            <td className="px-3 py-1.5 text-right tabular">{kurusTl(s.eskiKurus)}</td>
            <td className="px-3 py-1.5 text-right">
              <input key={`${s.yeniKurus}-${s.elle}`} aria-label={`${s.kisi.ad} ${s.kisi.soyad} yeni ücret`} title={s.elle ? "Elle girildi; hesaba dönmek için boşaltın" : "Elle değiştirilebilir"} disabled={saltOkunur || s.haric}
                className={cn("h-6 w-24 rounded border bg-transparent px-1 text-right text-xs font-semibold tabular disabled:border-transparent", s.elle && "border-primary bg-primary/10")}
                defaultValue={kurusTl(s.yeniKurus)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                onBlur={(e) => { if (!elleYaz(s, e.currentTarget.value) || (!e.currentTarget.value.trim() && !s.elle)) e.currentTarget.value = kurusTl(s.yeniKurus); }} />
            </td>
            <td className={cn("px-3 py-1.5 text-right tabular", s.farkKurus > 0 && "text-emerald-700 dark:text-emerald-400", s.farkKurus < 0 && "text-red-700 dark:text-red-400")}>{s.farkKurus && s.eskiKurus ? `%${((s.farkKurus / s.eskiKurus) * 100).toFixed(1).replace(".", ",")}` : "—"}</td>
            <td className="px-3 py-1.5 text-right tabular text-muted-foreground">{s.tabanUzaklik === null ? "—" : `%${s.tabanUzaklik.toFixed(1).replace(".", ",")}`}</td>
            <td className="px-3 py-1.5"><div className="flex gap-1 whitespace-nowrap">{s.uyarilar.map((u) => <DurumRozeti key={u} ton={TON[u]}>{ZAM_UYARILARI[u]}</DurumRozeti>)}</div></td>
          </tr>
        ))}
      </OrnekTablo>
      </div>

      {!saltOkunur && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="mr-auto text-xs text-muted-foreground">Net ve brüt ücretler ayrı toplanır. İşveren maliyeti bu ekranda hesaplanmaz.</span>
          {taslak && <Button size="sm" variant="ghost" onClick={yeniKarar}>Taslaktan çık</Button>}
          <Input className="h-8 w-56 text-xs" placeholder="Karar adı (ör. Ocak 2027 zammı)" maxLength={120} value={ad} onChange={(e) => setAd(e.target.value)} />
          <Button size="sm" disabled={mesgul || !!eksik || !!hatali || !degisen} onClick={() => void kaydet()}><Save className="size-3.5" /> {taslak ? "Taslağı güncelle" : "Taslak kaydet"}</Button>
        </div>
      )}
    </>
  );
}

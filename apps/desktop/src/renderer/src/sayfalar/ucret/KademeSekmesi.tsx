/**
 * Kademe ve bantlar: kademeler, seçilen yürürlükteki alt/orta/üst tutarlar, görevlerin kademesi ve çalışanların bandındaki yeri.
 * Grup genelidir. Hiçbir şey karttaki ücreti değiştirmez; düzeltme Zam ve Sıkışma sekmesinde taslak kararla yapılır.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, Trash2, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { bantOner, bantOrani, gecerliBant, type Tahakkuk, type UcretBandi, type UcretKademesi, type UcretYapisi } from "@bordro/db/ucret-bant";
import type { UcretKisi, UcretPersoneli } from "@bordro/db/ucret-zam";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { grupYetkisi } from "@/lib/alan-izin";
import { hataMesaji } from "@/lib/bicim";
import { useVeriTazele } from "@/lib/tazele";
import { cn } from "@/lib/utils";
import { useCalisma } from "../../calisma";
import { useSaltOkunur } from "../../uygulama";
import { BilgiSeridi, DurumRozeti, FiltreCubugu, KpiKart, OrnekTablo } from "../yanhaklar/YanHaklarOrtak";
import { kurusOku, kurusTl } from "./ZamSekmesi";

const buAy = (): string => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" }).slice(0, 7);
const aylik = (k: UcretKisi): number => k.ucretKurus * (k.ucretSekli === "GÜNLÜK" ? 30 : 1);
const ALANLAR = [["altKurus", "alt sınır"], ["ortaKurus", "orta"], ["ustKurus", "üst sınır"]] as const;
const SAYFA = 200;
type Durum = "" | "ALTI" | "USTU" | "ICI" | "YOK";

/** Alt, orta ve üst birlikte yazılır; odak üçünden çıkınca tek seferde kaydedilir. Geçersizse hiçbir şey kaydedilmez, yazılan ekranda kalır. Esc vazgeçer. */
function BantHucreleri({ kod, bant, soluk, saltOkunur, kaydet }: { kod: string; bant: UcretBandi | null; soluk: boolean; saltOkunur: boolean; kaydet: (b: UcretBandi) => Promise<boolean> }) {
  const kayitli = ALANLAR.map(([a]) => (bant ? kurusTl(bant[a]) : ""));
  const [taslak, setTaslak] = useState<string[] | null>(null);
  const [hatali, setHatali] = useState(false);
  const kutular = useRef<(HTMLInputElement | null)[]>([]);
  const metin = taslak ?? kayitli;
  const bitir = () => {
    if (!taslak) return;
    if (taslak.every((x, i) => x.trim() === kayitli[i])) { setTaslak(null); setHatali(false); return; }
    const [alt, orta, ust] = taslak.map(kurusOku);
    const sorun = taslak.some((x) => !x.trim()) ? "alt, orta ve üst tutarların üçünü de girin" : !alt || !orta || !ust ? "geçersiz tutar var" : alt > orta ? "alt sınır ortadan büyük olamaz" : orta > ust ? "orta, üst sınırdan büyük olamaz" : null;
    if (sorun || !alt || !orta || !ust) { setHatali(true); toast.error(`${kod}: ${sorun}. Bant kaydedilmedi.`); return; }
    setHatali(false);
    void kaydet({ altKurus: alt, ortaKurus: orta, ustKurus: ust }).then((ok) => { if (ok) setTaslak((x) => (x === taslak ? null : x)); else setHatali(true); });
  };
  return ALANLAR.map(([a, ad], i) => (
    <td key={a} className="px-1 py-1"><input ref={(e) => { kutular.current[i] = e; }} aria-label={`${kod} ${ad}`} aria-invalid={hatali} disabled={saltOkunur} inputMode="decimal" value={metin[i]}
      className={cn("ml-auto block h-6 w-20 rounded border bg-transparent px-1 text-right text-xs tabular", soluk && !taslak && "text-muted-foreground", hatali && "border-destructive")}
      onChange={(e) => { const v = e.target.value; setTaslak((x) => (x ?? kayitli).map((y, j) => (j === i ? v : y))); }}
      onKeyDown={(e) => { if (e.key === "Enter") bitir(); else if (e.key === "Escape") { setTaslak(null); setHatali(false); } }}
      onBlur={(e) => { if (!kutular.current.includes(e.relatedTarget as HTMLInputElement)) bitir(); }} /></td>
  ));
}

export function KademeSekmesi() {
  const { firma } = useCalisma();
  const saltOkunur = useSaltOkunur() || !grupYetkisi();
  const [ay, setAy] = useState(buAy());
  const [t, setT] = useState<Tahakkuk>("NET");
  const [yapi, setYapi] = useState<UcretYapisi | null>(null);
  const [personel, setPersonel] = useState<UcretPersoneli | null>(null);
  const [yeni, setYeni] = useState({ kod: "", ad: "" });
  const [sil, setSil] = useState<UcretKademesi | null>(null);
  const [bantSil, setBantSil] = useState<UcretKademesi | null>(null);
  const [durum, setDurum] = useState<Durum>("");
  const [ara, setAra] = useState("");
  const [sinir, setSinir] = useState(SAYFA);
  const yururluk = `${ay}-01`;
  const yukle = useCallback(async () => {
    if (!/^20\d{2}-\d{2}$/.test(ay)) return;
    const [y, p] = await Promise.all([window.api["ucret:yapi"](), window.api["ucret:personel"](`${ay}-01`)]);
    setYapi(y); setPersonel(p);
  }, [ay]);
  useEffect(() => { yukle().catch((e) => toast.error(hataMesaji(e))); }, [yukle]);
  useVeriTazele(yukle);

  const yap = async (is: () => Promise<unknown>, mesaj?: string): Promise<boolean> => {
    try { await is(); if (mesaj) toast.success(mesaj); await yukle(); return true; } catch (e) { toast.error(hataMesaji(e)); return false; }
  };
  const satirlar = useMemo(() => (personel?.kisiler ?? []).filter((k) => (!firma || k.firmaId === firma.id) && k.tahakkukSekli === t && k.ucretKurus > 0 && k.sozlesme !== "KISMİ SÜRELİ").map((k) => {
    const a = aylik(k), d: Exclude<Durum, ""> = !k.bant ? "YOK" : a < k.bant.altKurus ? "ALTI" : a > k.bant.ustKurus ? "USTU" : "ICI";
    return { k, aylik: a, durum: d, oran: k.bant ? bantOrani(a, k.bant) : null, eksik: d === "ALTI" ? k.bant!.altKurus - a : 0 };
  }), [personel, firma, t]);
  const gorunen = useMemo(() => {
    const q = ara.trim().toLocaleLowerCase("tr");
    return satirlar.filter((s) => (!durum || s.durum === durum) && (!q || `${s.k.ad} ${s.k.soyad} ${s.k.gorev ?? ""} ${s.k.kademeKod ?? ""} ${s.k.lokasyonAd ?? ""}`.toLocaleLowerCase("tr").includes(q)));
  }, [satirlar, durum, ara]);
  if (!yapi || !personel) return <div className="p-4 text-sm text-muted-foreground">Yükleniyor…</div>;

  const say = (d: Durum): number => satirlar.filter((s) => s.durum === d).length;
  const oner = async () => {
    const taban = personel.taban ? (t === "NET" ? personel.taban.netKurus : personel.taban.brutKurus) : 0;
    let n = 0;
    await yap(async () => {
      for (const k of yapi.kademeler) {
        if (gecerliBant(k, t, yururluk)) continue;
        const b = bantOner(personel.kisiler.filter((x) => x.kademeKod === k.kod && x.tahakkukSekli === t && x.sozlesme !== "KISMİ SÜRELİ").map(aylik), taban);
        if (b) { await window.api["ucret:bantKaydet"](k.id, yururluk, t, b); n++; }
      }
    });
    if (n) toast.success(`${n} kademeye mevcut ücretlerden bant yazıldı. Tutarları kontrol edip düzeltin.`);
    else toast.info("Bandı boş olan ve görevi bağlı çalışanı bulunan kademe yok.");
  };
  const bosGorev = yapi.gorevler.filter((g) => g.kisi && !g.kademeId).length;

  return (
    <>
      <FiltreCubugu>
        <label className="flex items-center gap-1">Yürürlük <Input type="month" className="h-7 w-40 text-xs" value={ay} onChange={(e) => { if (e.target.value) setAy(e.target.value); }} /></label>
        <select aria-label="Ücret biçimi" className="h-7 rounded-md border bg-background px-2 text-xs" value={t} onChange={(e) => setT(e.target.value as Tahakkuk)}><option value="NET">Net ücretler</option><option value="BRÜT">Brüt ücretler</option></select>
        <span className="text-muted-foreground">Kademeler ve görevlerin kademesi bütün firmalar için ortaktır.{!grupYetkisi() && " Değiştirmek için tüm firmalara yetkili olmak gerekir."}</span>
        {!saltOkunur && <Button size="sm" variant="outline" className="ml-auto h-7 text-xs" onClick={() => void oner()}><Wand2 className="size-3.5" /> Boş bantları mevcut ücretlerden öner</Button>}
      </FiltreCubugu>

      <div className="grid shrink-0 gap-3 xl:grid-cols-[3fr_2fr]">
        <OrnekTablo baslik="Kademeler ve bantlar (aylık, ₺)" basliklar={[{ ad: "Kod" }, { ad: "Kademe" }, { ad: "Alt", sag: true }, { ad: "Orta", sag: true }, { ad: "Üst", sag: true }, { ad: "Geçerli" }, { ad: "" }]}
          altBilgi={!saltOkunur && (
            <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void yap(() => window.api["ucret:kademeKaydet"]({ kod: yeni.kod, ad: yeni.ad, sira: yapi.kademeler.length + 1 })).then((ok) => { if (ok) setYeni({ kod: "", ad: "" }); }); }}>
              <Input className="h-7 w-20 text-xs" placeholder="Kod" maxLength={20} value={yeni.kod} onChange={(e) => setYeni({ ...yeni, kod: e.target.value })} />
              <Input className="h-7 w-52 text-xs" placeholder="Yeni kademenin adı" maxLength={120} value={yeni.ad} onChange={(e) => setYeni({ ...yeni, ad: e.target.value })} />
              <Button size="sm" variant="outline" className="h-7 text-xs" disabled={!yeni.kod.trim() || !yeni.ad.trim()}><Plus className="size-3.5" /> Ekle</Button>
            </form>)}>
          {!yapi.kademeler.length && <tr><td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">Henüz kademe yok. Örneğin G1 Satış Danışmanı ile başlayın.</td></tr>}
          {yapi.kademeler.map((k) => {
            const b = gecerliBant(k, t, yururluk), buradan = b?.yururluk === yururluk;
            return (
              <tr key={k.id} className="hover:bg-accent/40">
                {(["kod", "ad"] as const).map((a) => (
                  <td key={a} className="px-3 py-1"><input key={k[a]} aria-label={`${k.kod} ${a === "kod" ? "kademe kodu" : "kademe adı"}`} disabled={saltOkunur} className={cn("h-6 rounded border border-transparent bg-transparent px-1 text-xs hover:border-border", a === "kod" ? "w-10 font-medium" : "w-36")} defaultValue={k[a]} maxLength={a === "kod" ? 20 : 120}
                    onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                    onBlur={(e) => { const el = e.currentTarget, v = el.value.trim(); if (!v) el.value = k[a]; else if (v !== k[a]) void yap(() => window.api["ucret:kademeKaydet"]({ id: k.id, kod: k.kod, ad: k.ad, sira: k.sira, [a]: v })).then((ok) => { if (!ok) el.value = k[a]; }); }} /></td>
                ))}
                <BantHucreleri key={`${t}${ay}`} kod={k.kod} bant={b} soluk={!buradan} saltOkunur={saltOkunur} kaydet={(y) => yap(() => window.api["ucret:bantKaydet"](k.id, yururluk, t, y))} />
                <td className="px-3 py-1 text-xs text-muted-foreground">{!b ? "Bant yok" : buradan ? "Bu aydan" : `${b.yururluk.slice(5, 7)}.${b.yururluk.slice(0, 4)}'den`}</td>
                <td className="px-1 py-1"><div className="flex justify-end gap-1">
                  {!saltOkunur && buradan && <Button size="sm" variant="ghost" className="h-6 text-xs" title="Bu yürürlükteki bandı sil; önceki bant geçerli olur" onClick={() => setBantSil(k)}>Bandı sil</Button>}
                  {!saltOkunur && <Button size="sm" variant="ghost" className="h-6 px-1" aria-label={`${k.kod} kademesini sil`} onClick={() => setSil(k)}><Trash2 className="size-3.5" /></Button>}
                </div></td>
              </tr>
            );
          })}
        </OrnekTablo>

        <div className="flex max-h-96 min-h-0 flex-col">
          <OrnekTablo baslik="Görevlerin kademesi" basliklar={[{ ad: "Görev" }, { ad: "Çalışan", sag: true }, { ad: "Kademe" }]} altBilgi={bosGorev ? <span>{bosGorev} görev henüz bir kademeye bağlı değil.</span> : <span>Çalışanı olan bütün görevler bağlı.</span>}>
            {yapi.gorevler.map((g) => (
              <tr key={g.anahtar} className="hover:bg-accent/40"><td className="px-3 py-1">{g.ad}</td><td className="px-3 py-1 text-right tabular">{g.kisi}</td>
                <td className="px-3 py-1"><Secim etiket={`${g.ad} görevinin kademesi`} className="h-6 w-56 text-xs" bos="Bağlı değil" devreDisi={saltOkunur || !yapi.kademeler.length} deger={g.kademeId ? String(g.kademeId) : null} degisti={(d) => void yap(() => window.api["ucret:gorevKademe"](g.ad, d ? Number(d) : null))} secenekler={yapi.kademeler.map((k) => ({ deger: String(k.id), etiket: `${k.kod} ${k.ad}` }))} /></td></tr>
            ))}
          </OrnekTablo>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiKart etiket="Bandın altında" deger={String(say("ALTI"))} ton={say("ALTI") ? "uyari" : "normal"} alt={`Alt sınıra çıkarmak ayda ${kurusTl(satirlar.reduce((a, s) => a + s.eksik, 0))} ₺ (${t === "NET" ? "net" : "brüt"})`} />
        <KpiKart etiket="Bandın içinde" deger={String(say("ICI"))} alt="Alt ve üst sınır arasında" />
        <KpiKart etiket="Bandın üstünde" deger={String(say("USTU"))} alt="Zammı yavaşlatılabilecek kişiler" />
        <KpiKart etiket="Bandı olmayan" deger={String(say("YOK"))} alt="Görevi kademeye bağlı değil ya da bant girilmemiş" />
      </div>
      <OrnekTablo baslik={`Çalışanların bandındaki yeri (${t === "NET" ? "net" : "brüt"}, ${ay.slice(5)}.${ay.slice(0, 4)})`}
        basliklar={[{ ad: "Personel" }, { ad: "Firma" }, { ad: "Görev" }, { ad: "Kademe" }, { ad: "Aylık ücret (₺)", sag: true }, { ad: "Bant alt (₺)", sag: true }, { ad: "Bant orta (₺)", sag: true }, { ad: "Ortaya oranı", sag: true }, { ad: "Durum" }]}
        altBilgi={<><Input className="h-7 w-56 text-xs" placeholder="Ad, görev, kademe ara" value={ara} onChange={(e) => { setAra(e.target.value); setSinir(SAYFA); }} />
          <select aria-label="Durum" className="h-7 rounded-md border bg-background px-2 text-xs" value={durum} onChange={(e) => { setDurum(e.target.value as Durum); setSinir(SAYFA); }}><option value="">Hepsi</option><option value="ALTI">Bandın altında</option><option value="ICI">Bandın içinde</option><option value="USTU">Bandın üstünde</option><option value="YOK">Bandı yok</option></select>
          <span>{gorunen.length} kişi</span>{gorunen.length > sinir && <Button size="sm" variant="ghost" className="h-6 text-xs" onClick={() => setSinir((x) => x + SAYFA)}>Daha fazla göster</Button>}</>}>
        {gorunen.slice(0, sinir).map(({ k, aylik: a, durum: d, oran }) => (
          <tr key={k.personelId} className="hover:bg-accent/40">
            <td className="px-3 py-1.5 font-medium">{k.ad} {k.soyad}</td><td className="px-3 py-1.5 text-muted-foreground">{k.firmaKod}</td><td className="px-3 py-1.5">{k.gorev ?? "—"}</td><td className="px-3 py-1.5">{k.kademeKod ?? "—"}</td>
            <td className="px-3 py-1.5 text-right tabular">{kurusTl(a)}</td><td className="px-3 py-1.5 text-right tabular text-muted-foreground">{k.bant ? kurusTl(k.bant.altKurus) : "—"}</td><td className="px-3 py-1.5 text-right tabular text-muted-foreground">{k.bant ? kurusTl(k.bant.ortaKurus) : "—"}</td>
            <td className="px-3 py-1.5 text-right tabular">{oran === null ? "—" : oran.toLocaleString("tr-TR", { minimumFractionDigits: 2 })}</td>
            <td className="px-3 py-1.5"><DurumRozeti ton={d === "ALTI" ? "uyari" : d === "USTU" ? "bilgi" : d === "ICI" ? "yesil" : "notr"}>{d === "ALTI" ? "Bandın altında" : d === "USTU" ? "Bandın üstünde" : d === "ICI" ? "Bandın içinde" : "Bandı yok"}</DurumRozeti></td>
          </tr>
        ))}
      </OrnekTablo>
      <BilgiSeridi>Net ücret yalnız net bantla, brüt ücret yalnız brüt bantla karşılaştırılır. Kısmi süreliler listede yoktur. Öneri düğmesi kademedekilerin ortanca ücretini orta, %20 altını alt, %20 üstünü üst sınır yapar; bu bir başlangıç değeridir.</BilgiSeridi>
      <Onay acik={!!bantSil} kapat={() => setBantSil(null)} onayla={() => bantSil && yap(() => window.api["ucret:bantKaydet"](bantSil.id, yururluk, t, null), "Bant silindi")} baslik="Bant silinsin mi?" aciklama={bantSil ? `${bantSil.kod} ${bantSil.ad} kademesinin ${ay.slice(5)}.${ay.slice(0, 4)} yürürlüklü ${t === "NET" ? "net" : "brüt"} bandı silinecek. Varsa önceki bant geçerli olur.` : ""} />
      <Onay acik={!!sil} kapat={() => setSil(null)} onayla={() => sil && yap(() => window.api["ucret:kademeSil"](sil.id), "Kademe silindi")} baslik="Kademe silinsin mi?" aciklama={sil ? `${sil.kod} ${sil.ad} kademesi ve bantları silinecek. Bu kademeye bağlı görev varsa silinmez.` : ""} />
    </>
  );
}

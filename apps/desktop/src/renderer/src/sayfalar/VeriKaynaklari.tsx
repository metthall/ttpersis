/**
 * Veri Kaynakları (yalnız web/sunucu sürümü): bağlanılan kaynaklar kart olarak durur; bağlıysa yeşil yanar ve sunucu veriyi kendiliğinden çeker.
 * Bu ekran bordroya veri YAZMAZ: "Aktarımda aç" çekilen veriyi ilgili aktarım ekranına verir; eşleştirme, önizleme ve onay oradadır.
 */
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Database, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import type { VeriKaynagi, VeriKaynagiDosyasi, VeriKaynaklari as Veri } from "../../../shared/api";
import { Button } from "@/components/ui/button";
import { islemIzni } from "@/lib/alan-izin";
import { dosyaBeklet } from "@/lib/bekleyen-dosya";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { useCalisma } from "../calisma";
import { useSaltOkunur } from "../uygulama";
import { KaynakDetay } from "./veri-kaynaklari/KaynakDetay";
import { KaynakFormu } from "./veri-kaynaklari/KaynakFormu";
import { DurumRozeti, HEDEF, onceki, sayi, siklik, TUR, zaman, yolBirlestir } from "./veri-kaynaklari/ortak";

const KENAR: Record<VeriKaynagi["durum"], string> = { BAGLI: "border-l-emerald-500", CEKIYOR: "border-l-amber-500", HATA: "border-l-rose-500", BEKLIYOR: "border-l-sky-500", PASIF: "border-l-muted-foreground/40" };

export default function VeriKaynaklari() {
  const { firmalar, firmaSec, git } = useCalisma();
  const saltOkunur = useSaltOkunur();
  const yazabilir = !saltOkunur && islemIzni("kaynak.yaz"), isleyebilir = !saltOkunur && islemIzni("kaynak.isle");
  const [veri, setVeri] = useState<Veri | null>(null);
  const [form, setForm] = useState<{ k: VeriKaynagi | null } | null>(null);
  const [detay, setDetay] = useState<number | null>(null);
  const [silinecek, setSilinecek] = useState<number | null>(null);
  const [cekilen, setCekilen] = useState<ReadonlySet<number>>(new Set());
  const [mesgul, setMesgul] = useState(false);

  const yukle = useCallback(async () => { setVeri(await window.api["vk:liste"]()); }, []);
  useEffect(() => {
    void yukle().catch((e) => toast.error(hataMesaji(e)));
    const t = setInterval(() => { if (!document.hidden) void yukle().catch(() => undefined); }, 10_000);   // durum ve yeni veri kendiliğinden görünsün
    return () => clearInterval(t);
  }, [yukle]);

  const calistir = async (is: () => Promise<unknown>, mesaj?: string) => {
    setMesgul(true);
    try { await is(); if (mesaj) toast.success(mesaj); await yukle(); } catch (e) { toast.error(hataMesaji(e)); } finally { setMesgul(false); }
  };
  const cek = async (id: number) => {
    setCekilen((s) => new Set(s).add(id));
    try { await window.api["vk:cek"](id); await yukle(); } catch (e) { toast.error(hataMesaji(e)); }
    finally { setCekilen((s) => { const y = new Set(s); y.delete(id); return y; }); }
  };
  const ac = async (k: VeriKaynagi, d?: VeriKaynagiDosyasi) => {
    if (!k.hedef) return;
    setMesgul(true);
    try {
      dosyaBeklet(HEDEF[k.hedef].modul, await (d ? window.api["vk:dosyaAl"](d.id) : window.api["vk:veriAl"](k.id)));
      if (k.firmaId !== null) firmaSec(k.firmaId);
      git(HEDEF[k.hedef].modul);
    } catch (e) { toast.error(hataMesaji(e)); void yukle().catch(() => undefined); } finally { setMesgul(false); }
  };

  const kaynaklar = (veri?.kaynaklar ?? []).map((k) => (cekilen.has(k.id) ? { ...k, durum: "CEKIYOR" as const } : k));
  const say = (...d: Array<VeriKaynagi["durum"]>) => kaynaklar.filter((k) => d.includes(k.durum)).length;
  const secili = kaynaklar.find((k) => k.id === detay);
  const dosyali = (k: VeriKaynagi) => k.tur === "KLASOR" || k.tur === "EXCEL_DOSYA";
  const tekDosya = (k: VeriKaynagi) => dosyali(k) && !k.cokDosya;   // birden çok dosya seçiliyse birleşik tablo açılır

  return (
    <div className="flex h-full flex-col gap-4 overflow-auto p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Veri Kaynakları</h1>
          <p className="text-xs text-muted-foreground">Bağlı kaynaklardan veri kendiliğinden çekilir. Bordroya ve kartlara hiçbir şey kendiliğinden yazılmaz: veriyi ilgili ekranda açıp siz onaylarsınız.</p>
        </div>
        {yazabilir && <Button size="sm" onClick={() => setForm({ k: null })}><Plus /> Kaynak ekle</Button>}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([["Kaynak", kaynaklar.length, ""], ["Bağlı", say("BAGLI", "CEKIYOR"), "text-emerald-600 dark:text-emerald-400"], ["Şu an veri çekiyor", say("CEKIYOR"), ""], ["Bağlanamadı", say("HATA"), say("HATA") ? "text-destructive" : ""]] as const).map(([ad, n, s]) => (
          <div key={ad} className="rounded border bg-card px-4 py-3"><div className="text-xs text-muted-foreground">{ad}</div><div className={cn("mt-1 text-2xl font-semibold tabular-nums", s)}>{veri ? n : "…"}</div></div>))}
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {kaynaklar.map((k) => { const T = TUR[k.tur], yeni = k.dosyalar.filter((d) => d.durum === "YENI").length; return (
          <section key={k.id} aria-label={k.ad} className={cn("flex flex-col rounded border border-l-4 bg-card", KENAR[k.durum])}>
            <button type="button" className="flex flex-1 flex-col gap-3 p-4 text-left hover:bg-muted/40" onClick={() => setDetay(k.id)}>
              <span className="flex w-full items-start gap-3">
                <T.ikon className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{k.ad}</span>
                  <span className="block truncate text-xs text-muted-foreground">{T.ad}{dosyali(k) ? ` · ${k.cokDosya ? k.klasor : yolBirlestir(k.klasor, k.desen)}` : ""} · {siklik(k.siklikDk)}</span>
                  {k.firmaId !== null && <span className="block truncate text-xs text-muted-foreground">{firmalar.find((f) => f.id === k.firmaId)?.unvan}</span>}</span>
                <DurumRozeti durum={k.durum} />
              </span>
              {k.durum === "HATA"
                ? <span role="alert" className="line-clamp-3 text-xs text-destructive">{k.hata}</span>
                : <span className="text-xs text-muted-foreground">{k.bilgi}{yeni ? `${k.bilgi ? " · " : ""}${yeni} yeni dosya` : ""}</span>}
              <span className="mt-auto flex w-full items-end justify-between border-t pt-2 text-xs">
                <span><span className="block text-muted-foreground">Son bağlantı</span><span title={k.sonBasari ? zaman(k.sonBasari) : undefined}>{onceki(k.sonBasari)}</span></span>
                <span><span className="block text-muted-foreground">Son yeni veri</span><span title={k.sonDegisim ? zaman(k.sonDegisim) : undefined}>{onceki(k.sonDegisim)}</span></span>
                <span className="text-right"><span className="block text-muted-foreground">Satır</span><span className="font-semibold tabular-nums">{k.sonDegisim ? sayi(k.satir) : "-"}</span></span>
              </span>
            </button>
            <footer className="flex items-center gap-1 border-t px-2 py-1">
              {k.acabilir && !saltOkunur && k.hedef && (tekDosya(k) ? k.dosyalar[0] : k.gorebilir && k.sonDegisim) && <Button size="sm" variant="ghost" disabled={mesgul} title={HEDEF[k.hedef].ad} onClick={() => void ac(k, tekDosya(k) ? k.dosyalar[0] : undefined)}>Aktarımda aç</Button>}
              <span className="ml-auto flex gap-1">
                {isleyebilir && k.aktif && <Button size="icon" variant="ghost" title="Şimdi çek" aria-label={`${k.ad}: şimdi çek`} disabled={k.durum === "CEKIYOR"} onClick={() => void cek(k.id)}><RefreshCw className={cn(k.durum === "CEKIYOR" && "animate-spin")} /></Button>}
                {yazabilir && <Button size="icon" variant="ghost" title="Düzenle" onClick={() => setForm({ k })}><Pencil /></Button>}
                {yazabilir && (silinecek === k.id
                  ? <><Button size="sm" variant="destructive" disabled={mesgul} onClick={() => void calistir(() => window.api["vk:sil"](k.id), "Bağlantı silindi; kaynaktaki veriye dokunulmadı").then(() => setSilinecek(null))}>Bağlantıyı sil</Button><Button size="sm" variant="ghost" onClick={() => setSilinecek(null)}>Vazgeç</Button></>
                  : <Button size="icon" variant="ghost" title="Sil" onClick={() => setSilinecek(k.id)}><Trash2 /></Button>)}
              </span>
            </footer>
          </section>); })}
        {veri && !kaynaklar.length && <div className="rounded border border-dashed p-8 text-center text-sm text-muted-foreground md:col-span-2 xl:col-span-3"><Database className="mx-auto mb-2 size-6" />Henüz bağlı kaynak yok.{yazabilir ? " \"Kaynak ekle\" ile bir veritabanına, Excel dosyasına ya da klasöre bağlanın." : ""}</div>}
      </div>

      {form && <KaynakFormu duzenlenen={form.k} kok={veri?.kok ?? null} kapat={() => setForm(null)} kaydedildi={(id) => { setForm(null); toast.success("Kaydedildi, bağlanılıyor"); void yukle().catch(() => undefined); if (isleyebilir) void cek(id); }} />}
      {secili && <KaynakDetay k={secili} acabilir={secili.acabilir && !saltOkunur} mesgul={mesgul} kapat={() => setDetay(null)} dosyaAc={(d) => void ac(secili, d)} dosyaDurum={(d, durum) => void calistir(() => window.api["vk:durum"](d.id, durum))} />}
    </div>
  );
}

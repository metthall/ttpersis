/** Anahtar açma / kapsam değiştirme penceresi ve yeni anahtarı bir kez gösteren pencere. */
import { useState } from "react";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import type { ApiAnahtarSatiri, ApiGrubu, ApiOzeti, ApiYeniAnahtar } from "../../../../shared/api";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { useCalisma } from "../../calisma";

const gunSonra = (n: number) => new Intl.DateTimeFormat("sv-SE").format(new Date(Date.now() + n * 86_400_000));

export function AnahtarPenceresi({ satir, gruplar, kapat, bitti }: { satir: ApiAnahtarSatiri | null; gruplar: ApiOzeti["gruplar"]; kapat: () => void; bitti: (y: ApiYeniAnahtar | null) => void }) {
  const { firmalar } = useCalisma();
  const [ad, setAd] = useState(satir?.ad ?? ""), [tumu, setTumu] = useState(satir ? satir.firmalar === null : false), [secili, setSecili] = useState<number[]>(satir?.firmalar ?? []);
  const [grup, setGrup] = useState<ApiGrubu[]>(satir?.gruplar ?? ["firma", "parametre", "rapor"]), [sinir, setSinir] = useState(String(satir?.dakikaSiniri ?? 30)), [bitis, setBitis] = useState(satir?.bitis ?? gunSonra(30));
  const [hata, setHata] = useState(""), [yaziyor, setYaziyor] = useState(false);
  const degis = <T,>(l: T[], x: T, var_: boolean) => (var_ ? [...l, x] : l.filter((y) => y !== x));
  const kaydet = async () => {
    setYaziyor(true); setHata("");
    const g = { ad, firmalar: tumu ? null : secili, gruplar: grup, dakikaSiniri: Number(sinir), bitis };
    try {
      if (satir) { await window.api["api:anahtarGuncelle"](satir.id, g); toast.success("Anahtarın kapsamı kaydedildi"); bitti(null); }
      else bitti(await window.api["api:anahtarEkle"](g));
    } catch (e) { setHata(hataMesaji(e)); setYaziyor(false); }
  };
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader><DialogTitle>{satir ? satir.ad : "Yeni anahtar"}</DialogTitle><DialogDescription>Her uygulamaya ayrı anahtar verin; böylece birini diğerlerini bozmadan iptal edebilirsiniz.</DialogDescription></DialogHeader>
        <div className="space-y-4 text-sm">
          <label className="block space-y-1"><span className="font-medium">Uygulama adı</span><Input value={ad} maxLength={80} placeholder="Örnek: Claude denemesi" onChange={(e) => setAd(e.target.value)} /></label>
          <fieldset className="space-y-1.5"><legend className="mb-1 font-medium">Hangi firmaları görebilir</legend>
            <label className="flex items-center gap-2"><Checkbox checked={tumu} onCheckedChange={(v) => setTumu(v === true)} /> Tüm firmalar (sonradan eklenenler dahil)</label>
            {!tumu && <div className="grid max-h-40 gap-1.5 overflow-auto rounded-md border p-2.5 sm:grid-cols-2">{firmalar.map((f) => <label key={f.id} className="flex items-center gap-2"><Checkbox checked={secili.includes(f.id)} onCheckedChange={(v) => setSecili(degis(secili, f.id, v === true))} /><span className="truncate">{f.unvan}</span></label>)}</div>}
          </fieldset>
          <fieldset><legend className="mb-1 font-medium">Hangi verileri okuyabilir</legend>
            <div className="grid gap-2 sm:grid-cols-2">{gruplar.map((g) => <label key={g.kod} className="flex items-start gap-2"><Checkbox className="mt-0.5" checked={grup.includes(g.kod)} onCheckedChange={(v) => setGrup(degis(grup, g.kod, v === true))} /><span>{g.ad}<small className="block text-muted-foreground">{g.aciklama}{g.acik ? "" : " Şu an kapalı: \"Açık veriler\" sekmesinden açılır."}</small></span></label>)}</div>
          </fieldset>
          <div className="flex flex-wrap gap-4">
            <label className="space-y-1"><span className="block font-medium">Son kullanım</span><Input type="date" className="w-44" value={bitis} onChange={(e) => setBitis(e.target.value)} /></label>
            <div className="space-y-1"><span className="block font-medium">Dakikada en çok istek</span><Secim className="w-44" deger={sinir} secenekler={["30", "60", "120", "600"].map((d) => ({ deger: d, etiket: d }))} degisti={(d) => setSinir(d ?? "30")} /></div>
          </div>
          {hata && <p role="alert" className="text-red-700 dark:text-red-400">{hata}</p>}
        </div>
        <DialogFooter><Button variant="outline" onClick={kapat}>Vazgeç</Button><Button disabled={yaziyor} onClick={() => void kaydet()}>{satir ? "Kaydet" : "Anahtarı üret"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function Kopyala({ metin, etiket }: { metin: string; etiket: string }) {
  return (
    <div className="flex items-start gap-2 rounded-md border bg-muted/40 p-2.5">
      <code className="min-w-0 flex-1 text-xs break-all whitespace-pre-wrap select-all">{metin}</code>
      <Button size="sm" variant="outline" aria-label={`${etiket} kopyala`} onClick={() => void navigator.clipboard.writeText(metin).then(() => toast.success("Kopyalandı"), () => toast.error("Kopyalanamadı; metni seçip Ctrl+C yapın"))}><Copy /> Kopyala</Button>
    </div>
  );
}

export const claudeKomutu = (anahtar: string) => `claude mcp add --transport http hrstudio ${window.location.origin}/api/v1/mcp --header "Authorization: Bearer ${anahtar}"`;

export function YeniAnahtar({ anahtar, kapat }: { anahtar: string; kapat: () => void }) {
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-2xl" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader><DialogTitle>Anahtar hazır</DialogTitle><DialogDescription>Bu metin yalnız şimdi gösterilir. Kapatınca bir daha görülemez; kaybolursa yenisini üretirsiniz.</DialogDescription></DialogHeader>
        <div className="space-y-4 text-sm">
          <Kopyala metin={anahtar} etiket="Anahtarı" />
          <div className="space-y-1.5"><p><b className="font-medium">Claude'a bağlamak için</b> Claude Code yüklü bilgisayarda bu komutu bir kez çalıştırın:</p><Kopyala metin={claudeKomutu(anahtar)} etiket="Komutu" /></div>
          <p className="text-muted-foreground">Anahtarı mesajla ya da e-postayla göndermeyin. Başkasının eline geçerse listeden iptal edin.</p>
        </div>
        <DialogFooter><Button onClick={kapat}>Kopyaladım, kapat</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

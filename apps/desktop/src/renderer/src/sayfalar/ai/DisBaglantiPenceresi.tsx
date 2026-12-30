/** Dış bağlantı ekleme ve düzenleme. Sorulan alanları ve adımları katalog belirler (packages/db/src/akis/baglanti.ts). */
import { useState } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import { BAGLANTI_TURLERI, type BaglantiOzeti, type BaglantiTuru } from "@bordro/db/akis";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { istek } from "../../web/api-istemci";

const TURLER = (Object.keys(BAGLANTI_TURLERI) as BaglantiTuru[]).map((t) => ({ deger: t, etiket: BAGLANTI_TURLERI[t].ad }));

export function DisBaglantiPenceresi({ satir, kapat, bitti }: { satir: BaglantiOzeti | null; kapat: () => void; bitti: (id: number, tur: BaglantiTuru, adres?: string) => void }) {
  const [tur, setTur] = useState<BaglantiTuru>(satir?.tur ?? "notion"), [ad, setAd] = useState(satir?.ad ?? BAGLANTI_TURLERI.notion.ad), [acik, setAcik] = useState(satir?.acik ?? true);
  const [v, setV] = useState<Record<string, string>>({ adres: satir?.adres ?? "", desen: satir?.desen ?? "", baslik: satir?.baslik ?? "" }), [silinecek, setSilinecek] = useState(false), [hata, setHata] = useState(""), [giden, setGiden] = useState(false);
  const t = BAGLANTI_TURLERI[tur], kayitli = (x: string) => satir?.sirVar.includes(x) === true, eksik = !ad.trim() || t.alanlar.some((x) => x.zorunlu && !v[x.ad]?.trim() && !kayitli(x.ad));
  const turSec = (x: BaglantiTuru) => { if (ad === t.ad || !ad.trim()) setAd(BAGLANTI_TURLERI[x].ad); setTur(x); setV({}); setHata(""); };
  const kaydet = async () => {
    setGiden(true); setHata("");
    try { const r = await istek<{ id: number; adres?: string }>(satir ? "PUT" : "POST", `/api/dis-baglantilar${satir ? `/${satir.id}` : ""}`, { tur, ad, acik, ...(silinecek ? { anahtarSil: true } : {}), ...Object.fromEntries(t.alanlar.map((x) => [x.ad, v[x.ad] || null])) }); bitti(r.id, tur, r.adres); }
    catch (e) { setHata(hataMesaji(e)); setGiden(false); }
  };
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="max-h-[92vh] overflow-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>{satir ? satir.ad : "Bağlantı ekle"}</DialogTitle><DialogDescription>{t.aciklama}.</DialogDescription></DialogHeader>
        <form className="space-y-4 text-sm" onSubmit={(e) => { e.preventDefault(); void kaydet(); }}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1"><label htmlFor="db-tur" className="block font-medium">Servis</label><Secim id="db-tur" deger={tur} secenekler={TURLER} devreDisi={satir !== null} degisti={(x) => x && turSec(x as BaglantiTuru)} /></div>
            <label className="block space-y-1"><span className="font-medium">Görünen ad</span><Input value={ad} maxLength={60} onChange={(e) => setAd(e.target.value)} /></label>
          </div>
          <div className="space-y-2 rounded-md border bg-muted/30 px-3 py-2.5">
            <ol className="list-decimal space-y-1 pl-4 text-muted-foreground">{t.adimlar.map((x) => <li key={x}>{x}</li>)}</ol>
            {t.sayfa && <Button asChild size="sm" variant="outline"><a href={t.sayfa} target="_blank" rel="noreferrer"><ExternalLink /> {t.ad} sayfasını aç</a></Button>}
          </div>
          {t.alanlar.map((x) => (
            <label key={x.ad} className="block space-y-1"><span className="font-medium">{x.etiket}</span>
              <Input {...(x.gizli ? { type: "password", autoComplete: "new-password" } : {})} value={v[x.ad] ?? ""} placeholder={kayitli(x.ad) ? "Kayıtlı. Değiştirmek için yenisini yazın" : x.ornek} onChange={(e) => setV((l) => ({ ...l, [x.ad]: e.target.value }))} />
              {(x.gizli || x.ipucu) && <small className="block text-muted-foreground">{x.gizli ? "Şifrelenerek saklanır ve bir daha gösterilmez." : `${x.ipucu}.`}</small>}
              {x.gizli && !x.zorunlu && kayitli(x.ad) && <span className="flex items-center gap-2 pt-1"><Checkbox aria-label="Kayıtlı anahtarı kaldır" checked={silinecek} onCheckedChange={(y) => setSilinecek(y === true)} /> Kayıtlı anahtarı kaldır</span>}</label>
          ))}
          <label className="flex items-center gap-2"><Checkbox checked={acik} onCheckedChange={(x) => setAcik(x === true)} /> Açık (akışlarda, asistanda ve agentlarda kullanılsın)</label>
          {hata && <p role="alert" className="text-destructive">{hata}</p>}
          <DialogFooter><Button type="button" variant="outline" onClick={kapat}>Vazgeç</Button><Button type="submit" disabled={giden || eksik}>{giden && <Loader2 className="animate-spin" />} Kaydet</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

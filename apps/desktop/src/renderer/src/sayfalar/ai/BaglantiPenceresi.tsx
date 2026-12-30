/** Model bağlantısı ekleme ve düzenleme penceresi: önce servisteki modeller getirilir, kullanılacaklar işaretlenir. */
import { useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { istek } from "../../web/api-istemci";

export type Tur = "claude" | "openai" | "yerel";
export interface Baglanti { id: number; tur: Tur; ad: string; adres: string | null; modeller: string[]; etkin: boolean; anahtarVar: boolean }
export const TUR_ADI: Record<Tur, string> = { openai: "OpenAI API", claude: "Claude API", yerel: "Yerel model" };
const TURLER = (["openai", "yerel", "claude"] as const).map((t) => ({ deger: t, etiket: TUR_ADI[t] }));

export function BaglantiPenceresi({ satir, kapat, bitti }: { satir: Baglanti | null; kapat: () => void; bitti: () => void }) {
  const [tur, setTur] = useState<Tur>(satir?.tur ?? "openai"), [ad, setAd] = useState(satir?.ad ?? TUR_ADI.openai), [adres, setAdres] = useState(satir?.adres ?? "http://localhost:11434"), [anahtar, setAnahtar] = useState("");
  const [bulunan, setBulunan] = useState<string[] | null>(null), [secili, setSecili] = useState<string[]>(satir?.modeller ?? []), [etkin, setEtkin] = useState(satir?.etkin ?? true);
  const [hata, setHata] = useState(""), [is, setIs] = useState<"ara" | "kaydet" | null>(null);
  const yerel = tur === "yerel", servis = { tur, adres: yerel ? adres : null, anahtar: anahtar || null };
  // Servisin artık listelemediği ama seçili duran model de görünür, kaldırılabilsin.
  const liste = [...new Set([...(bulunan ?? []), ...secili])];
  const turSec = (t: Tur) => { if (ad === TUR_ADI[tur] || !ad.trim()) setAd(TUR_ADI[t]); setTur(t); setBulunan(null); setSecili([]); setHata(""); };
  const calis = async (ne: "ara" | "kaydet", f: () => Promise<void>) => { setIs(ne); setHata(""); try { await f(); } catch (e) { setHata(hataMesaji(e)); } setIs(null); };
  const ara = () => calis("ara", async () => {
    const { modeller } = await istek<{ modeller: string[] }>("POST", "/api/ai/modeller", { ...servis, id: satir?.id ?? null });
    setBulunan(modeller);
    if (!modeller.length) setHata(yerel ? "Serviste yüklü model yok. Önce modelin çalışacağı bilgisayara bir model indirin." : "Bu anahtarla kullanılabilen uygun model bulunamadı.");
    else if (modeller.length === 1) setSecili(modeller);
  });
  const kaydet = () => calis("kaydet", async () => {
    await istek(satir ? "PUT" : "POST", `/api/ai/baglantilar${satir ? `/${satir.id}` : ""}`, { ...servis, ad, modeller: secili, etkin });
    toast.success("Bağlantı kaydedildi"); bitti();
  });
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="max-h-[92vh] overflow-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>{satir ? satir.ad : "Bağlantı ekle"}</DialogTitle><DialogDescription>Bu bağlantının modellerini asistanı kullanma izni olan herkes seçebilir.</DialogDescription></DialogHeader>
        <form className="space-y-4 text-sm" onSubmit={(e) => { e.preventDefault(); if (secili.length) void kaydet(); else void ara(); }}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1"><label htmlFor="ai-tur" className="block font-medium">Servis</label><Secim id="ai-tur" deger={tur} secenekler={TURLER} devreDisi={satir !== null} degisti={(t) => t && turSec(t as Tur)} /></div>
            <label className="block space-y-1"><span className="font-medium">Görünen ad</span><Input value={ad} maxLength={60} onChange={(e) => setAd(e.target.value)} /></label>
          </div>
          {yerel && <label className="block space-y-1"><span className="font-medium">Adres</span><Input value={adres} onChange={(e) => setAdres(e.target.value)} /><small className="block text-muted-foreground">Ollama ya da LM Studio'nun çalıştığı bilgisayar. localhost, TT Persis sunucusunun kendisidir; oraya model kurmak için ttpersis.cmd menüsünde 9, sonra 15 (Qwen3.5 4B). Bu durumda asistan kısa düzende çalışır: her soruda yalnız uygun araçlar gider. Ekran kartlı başka bir bilgisayar için Gemma 4 12B ya da Qwen3.5 9B uygundur.</small></label>}
          <label className="block space-y-1"><span className="font-medium">API anahtarı{yerel ? " (gerekiyorsa)" : ""}</span><Input type="password" autoComplete="new-password" value={anahtar} placeholder={satir?.anahtarVar ? "Kayıtlı. Değiştirmek için yenisini yazın" : ""} onChange={(e) => setAnahtar(e.target.value)} />
            {!yerel && <small className="block text-muted-foreground">Şifrelenerek saklanır ve bir daha gösterilmez. Kullanım, servisin hesabınıza yazdığı ücretle çalışır.</small>}</label>
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2"><span className="font-medium">Kullanılacak modeller</span><Button type="button" size="sm" variant="outline" disabled={is !== null} onClick={() => void ara()}>{is === "ara" ? <Loader2 className="animate-spin" /> : <RefreshCw />} Modelleri getir</Button></div>
            {liste.length > 0
              ? <div className="grid max-h-52 gap-2 overflow-auto rounded-md border p-2.5 sm:grid-cols-2">{liste.map((m) => <label key={m} className="flex items-center gap-2"><Checkbox checked={secili.includes(m)} onCheckedChange={(v) => setSecili((l) => (v === true ? [...l, m] : l.filter((x) => x !== m)))} /><span className="break-all">{m}</span></label>)}</div>
              : <p className="text-muted-foreground">Bilgileri yazıp modelleri getirin, sonra kullanacaklarınızı işaretleyin.</p>}
          </div>
          <label className="flex items-center gap-2"><Checkbox checked={etkin} onCheckedChange={(v) => setEtkin(v === true)} /> Asistanda kullanılsın</label>
          {hata && <p role="alert" className="text-destructive">{hata}</p>}
          <DialogFooter><Button type="button" variant="outline" onClick={kapat}>Vazgeç</Button><Button type="submit" disabled={is !== null || !secili.length || !ad.trim()}>{is === "kaydet" && <Loader2 className="animate-spin" />} Kaydet</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

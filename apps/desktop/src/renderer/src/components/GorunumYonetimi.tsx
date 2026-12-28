/** Ayarlar: kayıtlı görünümlerin listesi ve özellikleri (ad, açıklama, açılışta uygula, kapsam). */
import { useState } from "react";
import { toast } from "sonner";
import { Download, RefreshCw, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  gorunumDisaAktar, gorunumIceAktar, gorunumOzellikleri, gorunumSil, gorunumUygula, gorunumuGuncelle, useGorunum, type Kapsam,
} from "@/lib/gorunum";
import { useCalisma } from "../calisma";

const KAPSAM_ETIKET: Array<[keyof Kapsam, string]> = [
  ["sutun", "Sütun düzeni"], ["siralama", "Sıralama"], ["suzgec", "Süzgeçler"], ["firma", "Firma ve gösterim"],
];

export function GorunumYonetimi() {
  const { aktif, gorunumler } = useGorunum();
  const { firma, gosterim } = useCalisma();
  const [ice, setIce] = useState(false);
  const [metin, setMetin] = useState("");
  const [adlar, setAdlar] = useState<Record<string, string>>({});

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Görünümler</CardTitle>
        <CardDescription>
          Görünüm, bütün modüllerin kaydedildiği andaki durumudur (tabloların sütun düzeni, sıralama, süzgeç ve çalışılan firma). Kaydettikten sonra yapılan
          değişiklikler görünüme yazılmaz; "Şu anki durumla güncelle" ile yeniden alınır. Yeni görünüm üst çubuktaki yer imi simgesinden kaydedilir.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {gorunumler.length === 0 && <p className="text-sm text-muted-foreground">Kayıtlı görünüm yok.</p>}
        {gorunumler.map((g) => (
          <div key={g.ad} className="space-y-2 rounded-lg border p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <input value={adlar[g.ad] ?? g.ad} onChange={(e) => setAdlar((a) => ({ ...a, [g.ad]: e.target.value }))}
                onBlur={() => { const y = adlar[g.ad]; if (y !== undefined && y.trim() && y !== g.ad) gorunumOzellikleri(g.ad, { ad: y }); setAdlar((a) => { const n = { ...a }; delete n[g.ad]; return n; }); }}
                className="h-8 w-56 rounded-md border border-input bg-background px-2 font-medium outline-none focus:border-ring" />
              {aktif === g.ad && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary">etkin</span>}
              <span className="text-xs text-muted-foreground">{Object.keys(g.tablolar).length} tablo · {new Date(g.olusturma).toLocaleDateString("tr-TR")}</span>
              <span className="flex-1" />
              <Button size="sm" variant="outline" onClick={() => gorunumUygula(g.ad)}>Uygula</Button>
              <Button size="sm" variant="ghost" title="Şu anki durumla güncelle" onClick={() => { gorunumuGuncelle(g.ad, { firmaId: firma?.id ?? null, gosterim }); toast.success("Görünüm şu anki durumla güncellendi"); }}><RefreshCw /> Şu anki durumla güncelle</Button>
              <Button size="icon-sm" variant="ghost" title="JSON olarak kopyala (programın varsayılanı yapmak için)"
                onClick={() => { const m = gorunumDisaAktar(g.ad); if (m) void navigator.clipboard.writeText(m).then(() => toast.success("Görünüm JSON olarak panoya kopyalandı"), () => toast.error("Panoya kopyalanamadı")); }}><Download /></Button>
              <Button size="icon-sm" variant="ghost" className="text-muted-foreground hover:text-destructive" title="Sil" onClick={() => gorunumSil(g.ad)}><Trash2 /></Button>
            </div>
            <input value={g.aciklama} onChange={(e) => gorunumOzellikleri(g.ad, { aciklama: e.target.value })} placeholder="Açıklama (isteğe bağlı)"
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs outline-none focus:border-ring" />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              <span className="text-muted-foreground">Uygulanacaklar:</span>
              {KAPSAM_ETIKET.map(([k, e]) => (
                <label key={k} className="inline-flex items-center gap-1.5">
                  <input type="checkbox" checked={g.kapsam[k]} onChange={(ev) => gorunumOzellikleri(g.ad, { kapsam: { [k]: ev.target.checked } as Partial<Kapsam> as Kapsam })} /> {e}
                </label>
              ))}
              <label className="ml-auto inline-flex items-center gap-1.5 font-medium">
                <input type="checkbox" checked={g.acilista} onChange={(ev) => gorunumOzellikleri(g.ad, { acilista: ev.target.checked })} /> Program açılırken uygula
              </label>
            </div>
          </div>
        ))}
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => setIce((v) => !v)}><Upload /> İçe aktar</Button>
        </div>
        {ice && (
          <div className="flex flex-col gap-1.5">
            <textarea value={metin} onChange={(e) => setMetin(e.target.value)} rows={5} placeholder="Görünüm JSON'unu yapıştırın"
              className="rounded-md border border-input bg-background p-2 font-mono text-xs outline-none focus:border-ring" />
            <Button size="sm" className="self-end" disabled={!metin.trim()}
              onClick={() => { const a = gorunumIceAktar(metin); if (a) { toast.success(`"${a}" eklendi`); setIce(false); setMetin(""); } else toast.error("Geçerli bir görünüm JSON'u değil"); }}>Ekle</Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

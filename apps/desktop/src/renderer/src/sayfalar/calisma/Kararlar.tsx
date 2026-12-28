/** Karar kaydı: bağlam, seçenekler, karar, gerekçe ve durum. Kararlar silinmek yerine "Geçersiz" yapılır; yazan kişi ve tarih görünür. */
import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { CalismaAlaniIci, CalismaIcerik, CalismaKararDurumu } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";

type Karar = CalismaIcerik["kararlar"][number];
const DURUMLAR: Record<CalismaKararDurumu, string> = { ONERILDI: "Önerildi", KABUL: "Kabul edildi", RED: "Reddedildi", GECERSIZ: "Geçersiz" };
const hata = (e: unknown) => toast.error(hataMesaji(e));
const BOS = { baslik: "", baglam: "", secenekler: "", karar: "", gerekce: "", durum: "ONERILDI" as CalismaKararDurumu, kararTarihi: "" };

export default function Kararlar({ ic }: { ic: CalismaAlaniIci }) {
  const [liste, setListe] = useState<Karar[]>([]);
  const [acik, setAcik] = useState<(typeof BOS & { id?: number }) | null>(null);
  const yukle = useCallback(() => window.api["alan:icerik"]({ alanId: ic.alan.id }).then((r) => setListe(r.kararlar), hata), [ic.alan.id]);
  useEffect(() => { setAcik(null); void yukle(); }, [yukle]);

  const kaydet = () => {
    if (!acik || !acik.baslik.trim()) return;
    const { id, kararTarihi, ...g } = acik;
    window.api["alan:kararKaydet"]({ id, alanId: ic.alan.id, ...g, kararTarihi: kararTarihi || null }).then(() => { setAcik(null); void yukle(); }, hata);
  };
  const alan = (ad: string, anahtar: "baglam" | "secenekler" | "karar" | "gerekce") => (
    <label className="block space-y-1"><span className="text-xs text-muted-foreground">{ad}</span>
      <Textarea rows={2} value={acik![anahtar]} onChange={(e) => setAcik({ ...acik!, [anahtar]: e.target.value })} /></label>
  );

  return (
    <div className="flex max-w-4xl gap-4 text-sm">
      <div className="w-72 shrink-0 space-y-1">
        {ic.duzenle && <Button size="sm" variant="outline" onClick={() => setAcik({ ...BOS })}><Plus className="size-3" /> Yeni karar</Button>}
        {liste.map((d) => (
          <button key={d.id} onClick={() => setAcik({ id: d.id, baslik: d.baslik, baglam: d.baglam, secenekler: d.secenekler, karar: d.karar, gerekce: d.gerekce, durum: d.durum, kararTarihi: d.kararTarihi ?? "" })}
            className={cn("w-full rounded border px-2 py-1.5 text-left hover:bg-accent", d.durum === "GECERSIZ" && "text-muted-foreground line-through")}>
            <div>{d.baslik}</div>
            <div className="text-xs text-muted-foreground">{DURUMLAR[d.durum]}{d.kararTarihi ? ` · ${d.kararTarihi}` : ""} · {d.yazan}</div>
          </button>
        ))}
        {liste.length === 0 && <p className="text-muted-foreground">Henüz karar kaydı yok.</p>}
      </div>
      {acik && (
        <div className="min-w-0 flex-1 space-y-2">
          <Input value={acik.baslik} onChange={(e) => setAcik({ ...acik, baslik: e.target.value })} placeholder="Karar başlığı" disabled={!ic.duzenle} />
          <fieldset disabled={!ic.duzenle} className="space-y-2">
            {alan("Bağlam: neden karar gerekti?", "baglam")}
            {alan("Değerlendirilen seçenekler", "secenekler")}
            {alan("Karar", "karar")}
            {alan("Gerekçe", "gerekce")}
            <div className="flex gap-2">
              <select aria-label="Durum" className="rounded border bg-background px-2 py-1" value={acik.durum} onChange={(e) => setAcik({ ...acik, durum: e.target.value as CalismaKararDurumu })}>
                {Object.entries(DURUMLAR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <Input type="date" className="w-40" aria-label="Karar tarihi" value={acik.kararTarihi} onChange={(e) => setAcik({ ...acik, kararTarihi: e.target.value })} />
            </div>
          </fieldset>
          {ic.duzenle && (
            <div className="flex gap-2">
              <Button size="sm" onClick={kaydet}>Kaydet</Button>
              {acik.id && <Button size="sm" variant="ghost" onClick={() => { if (window.confirm("Karar kaydı silinsin mi? (Silmek yerine “Geçersiz” yapmak izi korur.)")) window.api["alan:kararSil"]({ alanId: ic.alan.id, id: acik.id! }).then(() => { setAcik(null); void yukle(); }, hata); }}><Trash2 className="size-3" /></Button>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

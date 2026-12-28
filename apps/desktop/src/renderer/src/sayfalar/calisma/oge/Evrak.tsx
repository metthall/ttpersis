/** Evrak takibi: gelen/giden evrakın taraf, referans, son tarih ve durumu; son tarihi geçen açık evrak "gecikti" görünür. */
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { CalismaAlaniIci, CalismaOge } from "../../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { bugun, useOgeler } from "./ortak";

const DURUM: Record<string, string> = { BEKLIYOR: "Bekliyor", ISTENDI: "İstendi", GELDI: "Geldi", TAMAM: "Tamam", IPTAL: "İptal" };
const KAPALI = new Set(["TAMAM", "IPTAL"]);

export default function Evrak({ ic }: { ic: CalismaAlaniIci }) {
  const { liste, kaydet, sil } = useOgeler(ic, "EVRAK");
  const [filtre, setFiltre] = useState("ACIK");
  const [y, setY] = useState({ baslik: "", taraf: "", tarih: "" });
  const ekle = async () => {
    if (!y.baslik.trim()) return;
    if (await kaydet({ baslik: y.baslik.trim(), durum: "BEKLIYOR", tarih: y.tarih || null, veri: { taraf: y.taraf } })) setY({ baslik: "", taraf: "", tarih: "" });
  };
  const gecikti = (o: CalismaOge) => !!o.tarih && o.tarih < bugun() && !KAPALI.has(o.durum ?? "");
  const goster = (liste ?? []).filter((o) => filtre === "HEPSI" || (filtre === "ACIK" ? !KAPALI.has(o.durum ?? "") : filtre === "GECIKEN" ? gecikti(o) : true));
  return (
    <div className="max-w-5xl space-y-3 text-sm">
      <p className="text-muted-foreground">Evrakın kimden/kime gittiğini ve son tarihini izleyin. TC, IBAN ve ücret bilgisi yazmayın.</p>
      {ic.duzenle && (
        <div className="flex flex-wrap items-end gap-2 rounded-md border bg-card p-3">
          <label className="min-w-56 flex-1 space-y-1"><span className="text-xs text-muted-foreground">Evrak</span><Input value={y.baslik} onChange={(e) => setY({ ...y, baslik: e.target.value })} onKeyDown={(e) => e.key === "Enter" && void ekle()} placeholder="Örn. Sağlık raporu, vekâletname" /></label>
          <label className="w-52 space-y-1"><span className="text-xs text-muted-foreground">Taraf</span><Input value={y.taraf} onChange={(e) => setY({ ...y, taraf: e.target.value })} placeholder="Kurum / kişi" /></label>
          <label className="space-y-1"><span className="text-xs text-muted-foreground">Son tarih</span><Input type="date" value={y.tarih} onChange={(e) => setY({ ...y, tarih: e.target.value })} /></label>
          <Button size="sm" onClick={() => void ekle()} disabled={!y.baslik.trim()}><Plus className="size-3.5" /> Ekle</Button>
        </div>
      )}
      <div className="flex gap-1.5 text-xs">
        {([["ACIK", "Açık"], ["GECIKEN", "Geciken"], ["HEPSI", "Tümü"]] as const).map(([k, a]) => (
          <button key={k} onClick={() => setFiltre(k)} className={cn("rounded-md border px-2.5 py-1", filtre === k ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent")}>{a}</button>
        ))}
      </div>
      {liste === null ? <p className="text-muted-foreground">Yükleniyor…</p> : goster.length === 0 ? <p className="text-muted-foreground">Bu görünümde evrak yok.</p> : (
        <div className="overflow-hidden rounded-md border bg-card">
          <table className="tablo">
            <thead><tr><th>Evrak</th><th>Taraf</th><th>Son tarih</th><th>Durum</th><th className="w-10" /></tr></thead>
            <tbody>
              {goster.map((o) => (
                <tr key={o.id}>
                  <td><b>{o.baslik}</b></td>
                  <td className="text-muted-foreground">{o.veri?.taraf || "—"}</td>
                  <td className={cn(gecikti(o) && "font-medium text-destructive")}>{o.tarih ?? "—"}{gecikti(o) && " · gecikti"}</td>
                  <td>
                    <select aria-label="Durum" disabled={!ic.duzenle} value={o.durum ?? "BEKLIYOR"} onChange={(e) => void kaydet({ id: o.id, baslik: o.baslik, durum: e.target.value, tarih: o.tarih, veri: o.veri, surum: o.surum })} className="rounded border bg-background px-2 py-1 text-xs">
                      {Object.entries(DURUM).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </td>
                  <td>{ic.duzenle && <button aria-label="Sil" className="text-muted-foreground hover:text-destructive" onClick={() => void sil(o.id)}><Trash2 className="size-3.5" /></button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

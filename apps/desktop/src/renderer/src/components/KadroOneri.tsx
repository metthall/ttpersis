/**
 * Bekleyen kadro lokasyonu değişiklik önerileri: puantajdaki fiili yer kartın kadro lokasyonundan farklıysa
 * (15 günden fazla) onay istenir. Uyarı rozeti Puantaj başlığında ve açılış ekranında, onay paneli Norm Kadro'dadır.
 */
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { BellRing } from "lucide-react";
import type { PdksKadroOnerisi } from "@bordro/db/tipler";
import { Button } from "@/components/ui/button";
import { hataMesaji } from "@/lib/bicim";
import { useCalisma } from "../calisma";
import { useSaltOkunur } from "../uygulama";
import { useVeriTazele } from "@/lib/tazele";

export function useKadroOnerileri(): [PdksKadroOnerisi[], () => Promise<void>] {
  const [liste, setListe] = useState<PdksKadroOnerisi[]>([]);
  const yenile = useCallback(async () => {
    try { setListe(await window.api["puantaj:kadroOnerileri"]()); } catch { setListe([]); }
  }, []);
  useEffect(() => { void yenile(); }, [yenile]);
  useVeriTazele(yenile);
  return [liste, yenile];
}

export function KadroOneriUyarisi() {
  const { git } = useCalisma();
  const [liste] = useKadroOnerileri();
  if (!liste.length) return null;
  return (
    <button
      type="button" onClick={() => git("normKadro")}
      className="flex animate-pulse items-center gap-2 rounded-md border border-amber-500/50 bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-800 dark:text-amber-300"
      title="Puantajda fiili yeri kartındaki kadro lokasyonundan farklı çıkan kişiler var. Onay için Norm Kadro'ya gidin."
    >
      <BellRing className="size-3.5" /> {liste.length} kadro lokasyonu değişikliği onay bekliyor
    </button>
  );
}

export function KadroOneriPaneli({ degisti }: { degisti: () => void }) {
  const saltOkunur = useSaltOkunur();
  const [liste, yenile] = useKadroOnerileri();
  const [secili, setSecili] = useState<Set<string>>(new Set());
  const anahtar = (o: PdksKadroOnerisi) => `${o.personelId}|${o.donem}`;
  if (!liste.length) return null;

  const ver = async (karar: "ONAY" | "RET") => {
    const kararlar = liste.filter((o) => secili.has(anahtar(o))).map((o) => ({ personelId: o.personelId, donem: o.donem, karar }));
    if (!kararlar.length) return;
    try {
      const r = await window.api["puantaj:kadroKarar"](kararlar);
      toast.success(karar === "ONAY" ? `${r.onaylanan} kadro değişikliği işlendi` : `${r.reddedilen} öneri reddedildi`);
      setSecili(new Set());
      await yenile();
      degisti();
    } catch (e) { toast.error(hataMesaji(e)); }
  };
  const toggle = (k: string) => setSecili((s) => { const y = new Set(s); if (y.has(k)) y.delete(k); else y.add(k); return y; });

  return (
    <section className="rounded-md border border-amber-500/40 bg-amber-500/[0.06] p-3">
      <h2 className="text-sm font-semibold">Onay bekleyen kadro lokasyonu değişiklikleri ({liste.length})</h2>
      <p className="mb-2 text-xs text-muted-foreground">
        Bu kişiler başka bir lokasyonda 15 günden fazla çalıştı. Onaylarsanız kartın kadro lokasyonu değişir ve geçmişe rotasyon kaydı eklenir. Reddederseniz aynı ay için bir daha sorulmaz.
      </p>
      {!saltOkunur && (
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => setSecili(new Set(liste.map(anahtar)))}>Hepsini seç</Button>
          <Button size="sm" variant="ghost" onClick={() => setSecili(new Set())}>Temizle</Button>
          <Button size="sm" disabled={!secili.size} onClick={() => ver("ONAY")}>{secili.size} kişiyi onayla</Button>
          <Button size="sm" variant="outline" disabled={!secili.size} onClick={() => ver("RET")}>Reddet</Button>
        </div>
      )}
      <table className="w-full border-collapse text-sm">
        <tbody>
          {liste.map((o) => (
            <tr key={anahtar(o)} className="border-b last:border-0">
              <td className="w-8 py-1">{!saltOkunur && <input type="checkbox" checked={secili.has(anahtar(o))} onChange={() => toggle(anahtar(o))} />}</td>
              <td className="w-24 font-mono">{o.sicil || "—"}</td>
              <td>{o.personelAd}</td>
              <td className="text-muted-foreground">{o.mevcutLokasyon ?? "—"} → <span className="font-medium text-foreground">{o.onerilenLokasyon}</span></td>
              <td className="text-right text-xs text-muted-foreground">{o.donem} · {o.calisilanGun}/{o.toplamGun} gün · {o.ilkTarih}'den</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

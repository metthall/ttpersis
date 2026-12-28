/** Firma marka kiti: logo, vurgu rengi ve altbilgi. PDF çıktıları ve Word belgeleri antet olarak kullanır. */
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ImagePlus, Trash2 } from "lucide-react";
import type { Firma, MarkaBilgisi } from "../../../shared/api";
import { Button } from "@/components/ui/button";
import { hataMesaji } from "@/lib/bicim";

const VARSAYILAN_RENK = "#1E5B84";
const BOS: MarkaBilgisi = { renk: null, altBilgi: null, logo: null };

const firmadanAltBilgi = (f: Firma) =>
  [f.adres, [f.telefon && `Tel: ${f.telefon}`, f.eposta && `E-posta: ${f.eposta}`].filter(Boolean).join("  |  ")].filter(Boolean).join("\n");

export function MarkaKiti({ firma, saltOkunur }: { firma: Firma; saltOkunur: boolean }) {
  const [kayitli, setKayitli] = useState<MarkaBilgisi>(BOS);
  const [renk, setRenk] = useState<string | null>(null);
  const [alt, setAlt] = useState("");

  const yukle = useCallback(async (yalnizLogo = false) => {
    const m = await window.api["marka:getir"](firma.id);
    setKayitli(m);
    if (!yalnizLogo) {
      setRenk(m.renk);
      setAlt(m.altBilgi ?? "");
    }
  }, [firma.id]);
  useEffect(() => {
    setKayitli(BOS);
    setRenk(null);
    setAlt("");
    void yukle().catch((e) => toast.error(hataMesaji(e)));
  }, [yukle]);

  const degisti = renk !== kayitli.renk || alt.trim() !== (kayitli.altBilgi ?? "");
  const calistir = (is: () => Promise<unknown>) => void is().catch((e) => toast.error(hataMesaji(e)));

  return (
    <section className="flex min-h-0 flex-1 gap-6 overflow-auto pt-1">
      <div className="w-80 shrink-0 space-y-3">
        <div>
          <div className="mb-1 text-sm font-semibold">Logo</div>
          <div className="flex items-center gap-2">
            {!saltOkunur && (
              <Button size="sm" variant="outline" onClick={() => calistir(async () => {
                if (await window.api["marka:logoSec"](firma.id)) await yukle(true);
              })}><ImagePlus /> Logo seç</Button>
            )}
            {!saltOkunur && kayitli.logo && (
              <Button size="sm" variant="ghost" onClick={() => calistir(async () => {
                await window.api["marka:logoSil"](firma.id);
                await yukle(true);
              })}><Trash2 /> Kaldır</Button>
            )}
            <span className="text-xs text-muted-foreground">PNG / JPEG, en çok 1 MB</span>
          </div>
        </div>
        <div>
          <div className="mb-1 text-sm font-semibold">Vurgu rengi</div>
          <div className="flex items-center gap-2">
            <input type="color" aria-label="Vurgu rengi" disabled={saltOkunur} value={renk ?? VARSAYILAN_RENK}
              onChange={(e) => setRenk(e.target.value.toUpperCase())} className="h-8 w-12 cursor-pointer rounded border bg-card p-0.5" />
            <span className="text-sm tabular-nums">{renk ?? "yok (siyah-beyaz)"}</span>
            {!saltOkunur && renk && <Button size="sm" variant="ghost" onClick={() => setRenk(null)}>Renksiz</Button>}
          </div>
        </div>
        <div>
          <div className="mb-1 flex items-center justify-between">
            <label htmlFor="marka-alt" className="text-sm font-semibold">Altbilgi</label>
            {!saltOkunur && <Button size="sm" variant="link" className="h-auto p-0" onClick={() => setAlt(firmadanAltBilgi(firma))}>Firma bilgilerinden doldur</Button>}
          </div>
          <textarea id="marka-alt" rows={3} maxLength={400} readOnly={saltOkunur} value={alt} onChange={(e) => setAlt(e.target.value)}
            placeholder="Adres, telefon, e-posta, web, MERSİS no…" className="w-full resize-none rounded-md border bg-card px-3 py-2 text-sm outline-none focus:border-ring" />
        </div>
        {!saltOkunur && (
          <Button size="sm" disabled={!degisti} onClick={() => calistir(async () => {
            await window.api["marka:kaydet"](firma.id, { renk, altBilgi: alt });
            await yukle();
            toast.success("Marka kiti kaydedildi");
          })}>Kaydet</Button>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="mb-1 text-sm font-semibold">Antet önizlemesi</div>
        <div className="max-w-xl rounded-lg border bg-white p-4 text-neutral-900 shadow-sm">
          <div className="flex items-center gap-3 border-b-2 pb-2" style={{ borderColor: renk ?? "#111" }}>
            {kayitli.logo && <img src={kayitli.logo} alt="Firma logosu" className="max-h-12 max-w-36 object-contain" />}
            <div className="min-w-0">
              <div className="text-sm font-bold" style={{ color: renk ?? "#111" }}>ÜCRET HESAP PUSULASI</div>
              <div className="truncate text-xs text-neutral-600">{firma.unvan}</div>
            </div>
          </div>
          <div className="space-y-2 py-4">
            {[100, 92, 96, 60].map((g) => <div key={g} className="h-2 rounded bg-neutral-200" style={{ width: `${g}%` }} />)}
          </div>
          <div className="min-h-6 border-t pt-1.5 text-center text-[11px] whitespace-pre-line text-neutral-500">{alt.trim()}</div>
        </div>
        <p className="mt-2 max-w-xl text-xs text-muted-foreground">
          Bordro dökümü, ücret pusulası ve çıkış dökümü PDF'lerinde kullanılır. Word belgelerinde, şablonun üstbilgisi veya altbilgisi
          boşsa logo ve altbilgi kendiliğinden eklenir. Excel çıktıları değişmez.
        </p>
      </div>
    </section>
  );
}

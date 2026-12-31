/** Görev (pozisyon) bazlı norm kadro sekmesi: genel görev özeti ve lokasyon × görev tablosu. */
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Plus, Trash2, UserPlus } from "lucide-react";
import type { NormKadroOzeti } from "@bordro/db/tipler";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { islemIzni } from "../../lib/alan-izin";
import { useSaltOkunur } from "../../uygulama";
import { fmtFte } from "./ortak";

export function GorevNormSekmesi({
  veri,
  yenile,
  onTalepAc,
}: {
  veri: NormKadroOzeti;
  yenile: () => Promise<void>;
  onTalepAc: (lokasyonId: number, gorevAd: string, adet: number) => void;
}) {
  const saltOkunur = useSaltOkunur();
  const yazar = !saltOkunur && islemIzni("puantaj.yaz") && islemIzni("lokasyon.oku");
  const kaliciIzni = veri.kaliciNormYazabilir === true;
  const [ara, setAra] = useState("");
  const [yalnizHedefli, setYalnizHedefli] = useState(false);
  const [yalnizAcik, setYalnizAcik] = useState(false);
  const [lokId, setLokId] = useState<string | null>(null);
  const [gorevAd, setGorevAd] = useState("");
  const [normSayi, setNormSayi] = useState("1");
  const [kalici, setKalici] = useState(false);
  const [mesgul, setMesgul] = useState(false);
  const [sil, setSil] = useState<{ id: number; etiket: string } | null>(null);

  const genelOzet = useMemo(() => {
    const m = new Map<string, { anahtar: string; ad: string; norm: number; hedefVar: boolean; fiili: number; etkin: number; acikLok: number }>();
    for (const l of veri.lokasyonlar) {
      for (const g of l.gorevKirilimi ?? []) {
        let o = m.get(g.gorevAnahtar);
        if (!o) {
          o = { anahtar: g.gorevAnahtar, ad: g.gorevAd, norm: 0, hedefVar: false, fiili: 0, etkin: 0, acikLok: 0 };
          m.set(g.gorevAnahtar, o);
        }
        if (g.norm !== null) { o.norm += g.norm; o.hedefVar = true; }
        o.fiili += g.fiili;
        o.etkin += g.etkinFiili;
        if (g.fark !== null && g.fark < 0) o.acikLok += 1;
      }
    }
    return [...m.values()]
      .map((x) => ({ ...x, etkin: Math.round(x.etkin * 10) / 10, fark: x.hedefVar ? x.fiili - x.norm : null }))
      .sort((a, b) => (a.fark ?? Infinity) - (b.fark ?? Infinity) || b.fiili - a.fiili);
  }, [veri]);

  const satirlar = useMemo(() => {
    const q = ara.trim().toLocaleLowerCase("tr-TR");
    return veri.lokasyonlar.flatMap((l) =>
      (l.gorevKirilimi ?? [])
        .filter((g) => {
          if (yalnizHedefli && g.norm === null) return false;
          if (yalnizAcik && (g.fark === null || g.fark >= 0)) return false;
          if (!q) return true;
          return `${l.kod} ${l.ad} ${l.firmaKod} ${g.gorevAd}`.toLocaleLowerCase("tr-TR").includes(q);
        })
        .map((g) => ({ lok: l, g })),
    );
  }, [veri, ara, yalnizHedefli, yalnizAcik]);

  const ekle = async () => {
    if (!lokId) { toast.error("Lokasyon seçin"); return; }
    if (!gorevAd.trim()) { toast.error("Görev adı girin"); return; }
    if (!/^\d+$/.test(normSayi.trim()) || Number(normSayi.trim()) > 5000) { toast.error("Norm 0–5000 arasında bir tam sayı olmalı"); return; }
    const n = Number(normSayi.trim());
    setMesgul(true);
    try {
      await window.api["norm:gorevKaydet"]({ lokasyonId: Number(lokId), yil: veri.yil, ay: veri.ay, kalici, gorevAd: gorevAd.trim(), norm: n });
      toast.success("Görev norm hedefi kaydedildi");
      setGorevAd("");
      setNormSayi("1");
      await yenile();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  const gizliLoklar = veri.lokasyonlar.filter((l) => l.gizliAcik);

  return (
    <div className="space-y-4">
      {gizliLoklar.length > 0 && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300">
            <AlertTriangle className="size-4" /> Gizli pozisyon açığı tespit edildi ({gizliLoklar.length} lokasyon)
          </div>
          <p className="mt-1 text-muted-foreground">
            Toplam kadro sayısı normda veya üstünde görünmesine rağmen en az bir görevde açık var:{" "}
            {gizliLoklar.map((l) => `${l.kod} ${l.ad}`).join(", ")}.
          </p>
        </div>
      )}

      {yazar && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/30 p-2.5 text-xs">
          <span className="font-medium">Görev normu ekle / güncelle:</span>
          <div className="w-60">
            <Secim
              deger={lokId}
              degisti={setLokId}
              bos="Lokasyon seçin"
              secenekler={veri.lokasyonlar.map((l) => ({ deger: String(l.id), etiket: `${l.kod} — ${l.ad}` }))}
              etiket="Lokasyon seç"
            />
          </div>
          <Input
            className="h-8 w-52 text-xs"
            list="gorev-norm-liste"
            aria-label="Görev adı"
            placeholder="Görev adı"
            value={gorevAd}
            onChange={(e) => setGorevAd(e.target.value)}
          />
          <datalist id="gorev-norm-liste">
            {(veri.gorevSecenekleri ?? []).map((g) => <option key={g.anahtar} value={g.ad} />)}
          </datalist>
          <Input
            className="h-8 w-20 text-xs tabular-nums"
            type="number"
            min={0}
            max={5000}
            value={normSayi}
            onChange={(e) => setNormSayi(e.target.value)}
            aria-label="Hedef norm"
          />
          {kaliciIzni && (
            <label className="flex items-center gap-1.5">
              <Checkbox checked={kalici} onCheckedChange={(v) => setKalici(v === true)} /> Kalıcı
            </label>
          )}
          <Button size="sm" disabled={mesgul} onClick={() => void ekle()}>
            <Plus className="size-3.5" /> Kaydet
          </Button>
        </div>
      )}

      <div className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Genel görev özeti</h3>
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-xs">
            <thead className="bg-muted/40 text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Görev</th>
                <th className="px-3 py-2 text-right font-medium">Toplam Norm</th>
                <th className="px-3 py-2 text-right font-medium">Kayıtlı Fiili</th>
                <th className="px-3 py-2 text-right font-medium">Etkin FTE</th>
                <th className="px-3 py-2 text-right font-medium">Fark</th>
                <th className="px-3 py-2 text-right font-medium">Açık Lokasyon</th>
              </tr>
            </thead>
            <tbody>
              {genelOzet.map((g) => (
                <tr key={g.anahtar} className="border-t">
                  <td className="px-3 py-1.5 font-medium">{g.ad}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{g.hedefVar ? g.norm : "—"}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{g.fiili}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{fmtFte(g.etkin)}</td>
                  <td className={cn("px-3 py-1.5 text-right tabular-nums font-medium", g.fark !== null && g.fark < 0 && "text-amber-700 dark:text-amber-400", g.fark !== null && g.fark > 0 && "text-rose-700 dark:text-rose-400")}>
                    {g.fark === null ? "—" : g.fark > 0 ? `+${g.fark}` : g.fark}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{g.acikLok || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Lokasyon × görev matrisi ({satirlar.length})</h3>
          <Input
            className="h-8 w-56 text-xs"
            placeholder="Lokasyon veya görev ara…"
            aria-label="Lokasyon veya görev ara"
            value={ara}
            onChange={(e) => setAra(e.target.value)}
          />
          <label className="flex items-center gap-1.5 text-xs">
            <Checkbox checked={yalnizHedefli} onCheckedChange={(v) => setYalnizHedefli(v === true)} /> Yalnız hedef tanımlı
          </label>
          <label className="flex items-center gap-1.5 text-xs">
            <Checkbox checked={yalnizAcik} onCheckedChange={(v) => setYalnizAcik(v === true)} /> Yalnız eksik pozisyonlar
          </label>
        </div>

        <div className="max-h-[420px] overflow-auto rounded-lg border">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-muted text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Lokasyon</th>
                <th className="px-3 py-2 text-left font-medium">Görev</th>
                <th className="px-3 py-2 text-left font-medium">Kaynak</th>
                <th className="px-3 py-2 text-right font-medium">Norm</th>
                <th className="px-3 py-2 text-right font-medium">Fiili</th>
                <th className="px-3 py-2 text-right font-medium">Etkin FTE</th>
                <th className="px-3 py-2 text-right font-medium">Fark</th>
                <th className="px-3 py-2 text-right font-medium">İşlem</th>
              </tr>
            </thead>
            <tbody>
              {satirlar.length ? satirlar.map(({ lok, g }) => (
                <tr key={`${lok.id}-${g.gorevAnahtar}`} className="border-t">
                  <td className="px-3 py-1.5">
                    <span className="font-mono text-muted-foreground">{lok.kod}</span> {lok.ad}
                    {lok.gizliAcik && g.fark !== null && g.fark < 0 && (
                      <Badge variant="outline" className="ml-1.5 border-amber-500/40 bg-amber-500/10 text-[9.5px] text-amber-800 dark:text-amber-300">Gizli açık</Badge>
                    )}
                  </td>
                  <td className="px-3 py-1.5 font-medium">{g.gorevAd}</td>
                  <td className="px-3 py-1.5 text-muted-foreground">{g.norm === null ? "—" : g.kaynak === "DONEM" ? "Dönem" : "Kalıcı"}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{g.norm ?? "—"}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{g.fiili}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{fmtFte(g.etkinFiili)}</td>
                  <td className={cn("px-3 py-1.5 text-right tabular-nums font-medium", g.fark !== null && g.fark < 0 && "text-amber-700 dark:text-amber-400", g.fark !== null && g.fark > 0 && "text-rose-700 dark:text-rose-400")}>
                    {g.fark === null ? "—" : g.fark > 0 ? `+${g.fark}` : g.fark}
                  </td>
                  <td className="px-3 py-1 text-right">
                    <div className="inline-flex items-center gap-1">
                      {yazar && g.fark !== null && g.fark < 0 && (
                        <Button size="sm" variant="ghost" className="h-6 px-1.5 text-[11px]" onClick={() => onTalepAc(lok.id, g.gorevAd, -g.fark!)}>
                          <UserPlus className="size-3" /> Talep
                        </Button>
                      )}
                      {yazar && g.hedefId !== null && (
                        <Button size="icon" variant="ghost" className="size-6" title="Hedefi sil" aria-label="Görev hedefini sil" onClick={() => setSil({ id: g.hedefId!, etiket: `${lok.ad} — ${g.gorevAd}` })}>
                          <Trash2 className="size-3.5" />
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              )) : (
                <tr><td colSpan={8} className="p-6 text-center text-muted-foreground">Süzgece uyan görev satırı yok.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Onay
        acik={sil !== null}
        kapat={() => setSil(null)}
        baslik="Görev norm hedefi silinsin mi?"
        aciklama={`"${sil?.etiket ?? ""}" hedefi silinecek.`}
        onayla={async () => {
          if (!sil) return;
          try {
            await window.api["norm:gorevSil"](sil.id);
            toast.success("Görev hedefi silindi");
            await yenile();
          } catch (e) {
            toast.error(hataMesaji(e));
          }
        }}
      />
    </div>
  );
}

/**
 * Personel kartı "Çalışma dönemleri" sekmesi (şema v13): aynı işverende önceki (bitmiş) dönemler ve yeniden işe giriş.
 * Kart içinde bulunulan dönemi tutar; bordro, ay hangi döneme düşüyorsa o dönemin giriş/çıkış tarihini kullanır.
 */
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { LogIn, Pencil, Plus, Save, Trash2, X } from "lucide-react";
import type { IstihdamGecmisi } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hataMesaji } from "@/lib/bicim";
import { useVeriTazele } from "@/lib/tazele";

interface Props {
  personelId: number;
  iseGiris: string;
  istenCikis: string | null;
  cikisNedeni: string | null;
  saltOkunur: boolean;
  acik: boolean;
  /** Yeniden girişten sonra kart kapanıp liste yenilenir. */
  yenidenGirildi: () => void;
}
interface Taslak { id: number | null; ise_giris: string; isten_cikis: string; cikis_nedeni: string; aciklama: string }
const tr = (t: string | null) => (t ? t.split("-").reverse().join(".") : "—");

export function IstihdamDonemleri({ personelId, iseGiris, istenCikis, cikisNedeni, saltOkunur, acik, yenidenGirildi }: Props) {
  const [liste, setListe] = useState<IstihdamGecmisi[]>([]);
  const [taslak, setTaslak] = useState<Taslak | null>(null);
  const [yeniGiris, setYeniGiris] = useState("");

  const yukle = useCallback(async () => {
    setListe(await window.api["kayit:liste"]("istihdam_gecmisi", { personel_id: personelId }, ["-ise_giris"]));
  }, [personelId]);
  useEffect(() => {
    if (acik) void yukle().catch((e) => toast.error(hataMesaji(e)));
  }, [acik, yukle]);
  useVeriTazele(() => (acik ? yukle() : undefined), { pencerede: true });

  const kaydet = async () => {
    if (!taslak) return;
    const kayit = { ise_giris: taslak.ise_giris, isten_cikis: taslak.isten_cikis, cikis_nedeni: taslak.cikis_nedeni.trim() || null,
      aciklama: taslak.aciklama.trim() || null };
    try {
      if (taslak.id) await window.api["kayit:guncelle"]("istihdam_gecmisi", taslak.id, kayit);
      else await window.api["kayit:ekle"]("istihdam_gecmisi", { ...kayit, personel_id: personelId });
      setTaslak(null);
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };
  const sil = async (g: IstihdamGecmisi) => {
    if (!confirm(`${tr(g.ise_giris)} – ${tr(g.isten_cikis)} dönemi silinsin mi? Kilitli bordrolar değişmez.`)) return;
    try {
      await window.api["kayit:sil"]("istihdam_gecmisi", g.id);
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };
  const yenidenGir = async () => {
    try {
      await window.api["personel:yenidenGiris"](personelId, yeniGiris);
      toast.success("Yeniden işe giriş kaydedildi; önceki dönem geçmişe taşındı");
      yenidenGirildi();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  return (
    <div className="space-y-4 text-sm">
      <div className="rounded-md border p-3">
        <div className="mb-1 text-xs font-semibold">Kartın dönemi (güncel)</div>
        <div className="tabular">{tr(iseGiris)} – {istenCikis ? `${tr(istenCikis)} (çıkış kodu ${cikisNedeni ?? "yok"})` : "devam ediyor"}</div>
        {istenCikis && !saltOkunur && (
          <div className="mt-3 flex items-end gap-2">
            <div className="space-y-1">
              <Label htmlFor="yeni-giris" className="text-xs">Yeni işe giriş tarihi</Label>
              <Input id="yeni-giris" type="date" className="h-8 w-44" value={yeniGiris} min={istenCikis} onChange={(e) => setYeniGiris(e.target.value)} />
            </div>
            <Button type="button" size="sm" disabled={!yeniGiris} onClick={() => void yenidenGir()}><LogIn /> Yeniden işe giriş</Button>
            <span className="text-xs text-muted-foreground">Bu dönem geçmişe taşınır, kart yeni girişle açılır.</span>
          </div>
        )}
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <div className="text-xs font-semibold">Önceki dönemler</div>
          {!saltOkunur && !taslak && (
            <Button type="button" size="sm" variant="outline" onClick={() => setTaslak({ id: null, ise_giris: "", isten_cikis: "", cikis_nedeni: "", aciklama: "" })}>
              <Plus /> Dönem ekle
            </Button>
          )}
        </div>
        {taslak && (
          <div className="mb-3 grid grid-cols-[repeat(4,minmax(0,1fr))_auto] items-end gap-2 rounded-md border p-3">
            <div className="space-y-1"><Label className="text-xs">İşe giriş</Label>
              <Input type="date" className="h-8" value={taslak.ise_giris} onChange={(e) => setTaslak({ ...taslak, ise_giris: e.target.value })} /></div>
            <div className="space-y-1"><Label className="text-xs">İşten çıkış</Label>
              <Input type="date" className="h-8" value={taslak.isten_cikis} onChange={(e) => setTaslak({ ...taslak, isten_cikis: e.target.value })} /></div>
            <div className="space-y-1"><Label className="text-xs">Çıkış kodu (SGK)</Label>
              <Input className="h-8" value={taslak.cikis_nedeni} maxLength={2} onChange={(e) => setTaslak({ ...taslak, cikis_nedeni: e.target.value })} /></div>
            <div className="space-y-1"><Label className="text-xs">Açıklama</Label>
              <Input className="h-8" value={taslak.aciklama} onChange={(e) => setTaslak({ ...taslak, aciklama: e.target.value })} /></div>
            <div className="flex gap-1">
              <Button type="button" size="icon" className="size-8" onClick={() => void kaydet()} title="Kaydet"><Save /></Button>
              <Button type="button" size="icon" variant="ghost" className="size-8" onClick={() => setTaslak(null)} title="Vazgeç"><X /></Button>
            </div>
          </div>
        )}
        {liste.length === 0 ? (
          <div className="text-xs text-muted-foreground">Önceki dönem yok.</div>
        ) : (
          <table className="w-full text-xs">
            <thead className="text-muted-foreground"><tr className="text-left">
              <th className="py-1 font-normal">İşe giriş</th><th className="font-normal">İşten çıkış</th><th className="font-normal">Kod</th>
              <th className="font-normal">Açıklama</th><th />
            </tr></thead>
            <tbody>
              {liste.map((g) => (
                <tr key={g.id} className="border-t">
                  <td className="py-1 tabular">{tr(g.ise_giris)}</td>
                  <td className="tabular">{tr(g.isten_cikis)}</td>
                  <td>{g.cikis_nedeni ?? ""}</td>
                  <td>{g.aciklama ?? ""}{g.cikis_kaydi ? " (kıdem/ihbar kaydı saklı)" : ""}</td>
                  <td className="text-right">
                    {!saltOkunur && (
                      <>
                        <Button type="button" size="icon" variant="ghost" className="size-7" title="Düzenle"
                          onClick={() => setTaslak({ id: g.id, ise_giris: g.ise_giris, isten_cikis: g.isten_cikis, cikis_nedeni: g.cikis_nedeni ?? "", aciklama: g.aciklama ?? "" })}>
                          <Pencil />
                        </Button>
                        <Button type="button" size="icon" variant="ghost" className="size-7" title="Sil" onClick={() => void sil(g)}><Trash2 /></Button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mt-2 text-[11px] text-muted-foreground">
          Bordro, ay hangi döneme düşüyorsa o dönemin giriş/çıkış tarihini kullanır (prim günü, SGK giriş/çıkış günü, çıkış kodu).
          Önceki dönemin ücret ve grubu ayrıca tutulmaz; kilitli aylar kayıtlı haliyle kalır.
        </p>
      </div>
    </div>
  );
}

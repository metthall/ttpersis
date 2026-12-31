/** Seçili lokasyonun detay paneli: görev norm kırılımı ve personel listesi (FTE, uzun izin, destek, atama). */
import { useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, EyeOff, Plus, Trash2, Undo2, UserPlus, X } from "lucide-react";
import type { NormKadroKisi, NormKadroSatiri } from "@bordro/db/tipler";
import { Onay } from "@/components/Onay";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { islemIzni } from "../../lib/alan-izin";
import { useSaltOkunur } from "../../uygulama";
import { KAYNAK_ETIKET, fmtFark, fmtFte, fmtKurus, fmtYuzde } from "./ortak";

export function LokasyonDetayPanel({
  lokasyon,
  yil,
  ay,
  ucretGorunur,
  gorevSecenekleri,
  secili,
  onToggleKisi,
  onAta,
  onIsaretle,
  onNormDuzenle,
  onTalepAc,
  kapat,
  yenile,
}: {
  lokasyon: NormKadroSatiri;
  yil: number;
  ay: number;
  ucretGorunur: boolean;
  gorevSecenekleri: Array<{ anahtar: string; ad: string; kisi: number }>;
  secili: Set<number>;
  onToggleKisi: (id: number) => void;
  onAta: (idler: number[], lokId: number | null) => Promise<void>;
  onIsaretle: (k: NormKadroKisi, disi: boolean) => Promise<void>;
  onNormDuzenle: () => void;
  onTalepAc: (gorevAd?: string, adet?: number) => void;
  kapat: () => void;
  yenile: () => Promise<void>;
}) {
  const saltOkunur = useSaltOkunur();
  const yazar = !saltOkunur && islemIzni("puantaj.yaz") && islemIzni("lokasyon.oku");
  const personelYazar = !saltOkunur && islemIzni("personel.yaz");
  const kaliciIzni = islemIzni("lokasyon.yaz");
  const [yeniGorev, setYeniGorev] = useState("");
  const [yeniNorm, setYeniNorm] = useState("1");
  const [kalici, setKalici] = useState(false);
  const [mesgul, setMesgul] = useState(false);
  const [silId, setSilId] = useState<{ id: number; ad: string } | null>(null);

  const gorevKaydet = async () => {
    if (!yeniGorev.trim()) { toast.error("Görev adı girin"); return; }
    if (!/^\d+$/.test(yeniNorm.trim()) || Number(yeniNorm.trim()) > 5000) { toast.error("Norm 0–5000 arasında bir tam sayı olmalı"); return; }
    const n = Number(yeniNorm.trim());
    setMesgul(true);
    try {
      await window.api["norm:gorevKaydet"]({ lokasyonId: lokasyon.id, yil, ay, kalici, gorevAd: yeniGorev.trim(), norm: n });
      toast.success("Görev norm hedefi kaydedildi");
      setYeniGorev("");
      setYeniNorm("1");
      await yenile();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  const gorevSil = async (id: number) => {
    try {
      await window.api["norm:gorevSil"](id);
      toast.success("Görev norm hedefi kaldırıldı");
      await yenile();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  return (
    <section className="rounded-lg border bg-card p-4 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm text-muted-foreground">{lokasyon.kod}</span>
            <h3 className="text-base font-semibold">{lokasyon.ad}</h3>
            <Badge variant="outline" className="text-[10px]">{lokasyon.firmaKod}</Badge>
            {lokasyon.birim && <Badge variant="secondary" className="text-[10px]">{lokasyon.birim}</Badge>}
            {lokasyon.bolge && <span className="text-xs text-muted-foreground">{lokasyon.bolge}</span>}
            {lokasyon.il && <span className="text-xs text-muted-foreground">· {lokasyon.il}</span>}
            {lokasyon.gizliAcik && (
              <Badge variant="outline" className="border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-800 dark:text-amber-300">
                <AlertTriangle className="mr-1 size-3" /> Gizli pozisyon açığı
              </Badge>
            )}
          </div>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
            <span>Norm: <b className="text-foreground">{lokasyon.norm ?? "—"}</b> ({lokasyon.hedefKaynak === "DONEM" ? "dönemlik" : lokasyon.hedefKaynak === "SABIT" ? "sabit" : "tanımsız"})</span>
            <span>Fiili: <b className="text-foreground">{lokasyon.fiili}</b></span>
            <span>Etkin FTE: <b className="text-foreground">{fmtFte(lokasyon.etkinFiili)}</b></span>
            <span>Fark: <b className={cn(lokasyon.norm !== null && lokasyon.fark < 0 && "text-amber-700 dark:text-amber-400", lokasyon.norm !== null && lokasyon.fark > 0 && "text-rose-700 dark:text-rose-400")}>{fmtFark(lokasyon.fark, lokasyon.norm)}</b></span>
            <span>Doluluk: <b className="text-foreground">{fmtYuzde(lokasyon.dolulukOrani)}</b></span>
            <span>Destek net: <b className="text-foreground">{lokasyon.netDestekGun ? `${lokasyon.netDestekGun > 0 ? "+" : ""}${lokasyon.netDestekGun} gün` : "0"}</b></span>
            <span>FM saat: <b className="text-foreground">{lokasyon.fmSaat ?? 0}</b></span>
            {ucretGorunur && <span>Maliyet: <b className="text-foreground">{fmtKurus(lokasyon.maliyetKurus)}</b></span>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {yazar && (
            <>
              <Button size="sm" variant="outline" onClick={onNormDuzenle}>Norm düzenle</Button>
              <Button size="sm" variant="outline" onClick={() => onTalepAc(undefined, lokasyon.fark < 0 ? -lokasyon.fark : 1)}>
                <UserPlus className="size-3.5" /> Talep aç
              </Button>
            </>
          )}
          <Button size="icon" variant="ghost" className="size-8" aria-label="Detay panelini kapat" onClick={kapat}>
            <X className="size-4" />
          </Button>
        </div>
      </div>

      {/* Görev kırılımı */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Görev bazlı norm kırılımı</h4>
          {yazar && (
            <div className="flex flex-wrap items-center gap-1.5">
              <Input
                className="h-7 w-44 text-xs"
                list="lok-gorev-liste"
                aria-label="Görev adı"
                placeholder="Görev adı"
                value={yeniGorev}
                onChange={(e) => setYeniGorev(e.target.value)}
              />
              <datalist id="lok-gorev-liste">
                {gorevSecenekleri.map((g) => <option key={g.anahtar} value={g.ad} />)}
              </datalist>
              <Input
                className="h-7 w-16 text-xs tabular-nums"
                type="number"
                min={0}
                max={5000}
                value={yeniNorm}
                onChange={(e) => setYeniNorm(e.target.value)}
                aria-label="Görev norm sayısı"
              />
              {kaliciIzni && (
                <label className="flex items-center gap-1 text-[11px] text-muted-foreground">
                  <Checkbox checked={kalici} onCheckedChange={(v) => setKalici(v === true)} /> Kalıcı
                </label>
              )}
              <Button size="sm" variant="outline" className="h-7 text-xs" disabled={mesgul} onClick={() => void gorevKaydet()}>
                <Plus className="size-3.5" /> Hedef ekle
              </Button>
            </div>
          )}
        </div>

        {(lokasyon.gorevKirilimi ?? []).length > 0 ? (
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-xs">
              <thead className="bg-muted/40 text-muted-foreground">
                <tr>
                  <th className="px-2.5 py-1.5 text-left font-medium">Görev</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Norm</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Fiili</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Etkin FTE</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Uzun izin</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Fark</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {(lokasyon.gorevKirilimi ?? []).map((g) => (
                  <tr key={g.gorevAnahtar} className="border-t">
                    <td className="px-2.5 py-1.5 font-medium">
                      {g.gorevAd}
                      {g.norm !== null && (
                        <Badge variant="outline" className="ml-1.5 text-[9.5px]">{g.kaynak === "DONEM" ? "Dönem" : "Kalıcı"}</Badge>
                      )}
                    </td>
                    <td className="px-2.5 py-1.5 text-right tabular-nums">{g.norm ?? "—"}</td>
                    <td className="px-2.5 py-1.5 text-right tabular-nums">{g.fiili}</td>
                    <td className="px-2.5 py-1.5 text-right tabular-nums">{fmtFte(g.etkinFiili)}</td>
                    <td className="px-2.5 py-1.5 text-right tabular-nums">{g.uzunIzinliSayisi || "—"}</td>
                    <td className={cn("px-2.5 py-1.5 text-right tabular-nums font-medium", g.fark !== null && g.fark < 0 && "text-amber-700 dark:text-amber-400", g.fark !== null && g.fark > 0 && "text-rose-700 dark:text-rose-400")}>
                      {g.fark === null ? "—" : g.fark > 0 ? `+${g.fark}` : g.fark}
                    </td>
                    <td className="px-2.5 py-1 text-right">
                      <div className="inline-flex items-center gap-1">
                        {yazar && g.fark !== null && g.fark < 0 && (
                          <Button size="sm" variant="ghost" className="h-6 px-1.5 text-[11px]" onClick={() => onTalepAc(g.gorevAd, -g.fark!)}>
                            Talep aç
                          </Button>
                        )}
                        {yazar && g.hedefId !== null && (
                          <Button size="icon" variant="ghost" className="size-6" title="Hedefi sil" aria-label={`${g.gorevAd} hedefini sil`} onClick={() => setSilId({ id: g.hedefId!, ad: g.gorevAd })}>
                            <Trash2 className="size-3.5" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Bu lokasyonda henüz görev hedefi veya çalışan yok.</p>
        )}
      </div>

      {/* Personel listesi */}
      <div className="space-y-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Personeller ({lokasyon.kisiler.length})</h4>
        {lokasyon.kisiler.length > 0 ? (
          <div className="max-h-72 overflow-auto rounded-md border">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-muted text-muted-foreground">
                <tr>
                  {yazar && <th className="w-8 px-2 py-1.5" />}
                  <th className="px-2 py-1.5 text-left font-medium">Sicil</th>
                  <th className="px-2 py-1.5 text-left font-medium">Ad Soyad / Dağılım</th>
                  <th className="px-2 py-1.5 text-left font-medium">Görev</th>
                  <th className="px-2 py-1.5 text-left font-medium">Kaynak</th>
                  <th className="px-2 py-1.5 text-right font-medium">FTE</th>
                  <th className="px-2 py-1.5 text-right font-medium">İzin (gün)</th>
                  <th className="px-2 py-1.5 text-right font-medium">FM Saat</th>
                  <th className="px-2 py-1.5 text-right font-medium">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {lokasyon.kisiler.map((k) => (
                  <tr key={k.personelId} className="border-t">
                    {yazar && (
                      <td className="px-2 py-1">
                        <input
                          type="checkbox"
                          aria-label={`${k.ad} ${k.soyad} seç`}
                          checked={secili.has(k.personelId)}
                          onChange={() => onToggleKisi(k.personelId)}
                        />
                      </td>
                    )}
                    <td className="px-2 py-1 font-mono">{k.sicil ?? "—"}</td>
                    <td className="px-2 py-1">
                      <span className="font-medium">{k.ad} {k.soyad}</span>
                      <span className="ml-1.5 text-muted-foreground">{k.firmaKod} · {k.subeKod}</span>
                      {k.sozlesmeTuru === "KISMİ SÜRELİ" && <Badge variant="outline" className="ml-1.5 text-[9.5px]">Kısmi</Badge>}
                      {k.uzunIzinli && <Badge variant="outline" className="ml-1.5 border-amber-500/40 bg-amber-500/10 text-[9.5px] text-amber-800 dark:text-amber-300">Uzun izinli</Badge>}
                      {k.dagilim && <div className="text-[11px] text-muted-foreground">{k.dagilim}</div>}
                    </td>
                    <td className="px-2 py-1">{k.gorev ?? "—"}</td>
                    <td className={cn("px-2 py-1", KAYNAK_ETIKET[k.kaynak].sinif)}>{KAYNAK_ETIKET[k.kaynak].ad}</td>
                    <td className="px-2 py-1 text-right tabular-nums">
                      {fmtFte(k.etkinFte)}
                      {k.fte !== undefined && k.etkinFte !== k.fte && <span className="text-muted-foreground"> / {fmtFte(k.fte)}</span>}
                    </td>
                    <td className="px-2 py-1 text-right tabular-nums">{k.izinGun || "—"}</td>
                    <td className="px-2 py-1 text-right tabular-nums">{k.fmSaat || "—"}</td>
                    <td className="px-2 py-1 text-right">
                      {yazar && (
                        <div className="inline-flex">
                          {k.kaynak === "ELLE" && (
                            <Button size="icon" variant="ghost" className="size-6" title="Elle atamayı kaldır (puantaja dön)" aria-label={`${k.ad} ${k.soyad} elle atamayı kaldır`} onClick={() => void onAta([k.personelId], null)}>
                              <Undo2 className="size-3.5" />
                            </Button>
                          )}
                          {personelYazar && (
                            <Button size="icon" variant="ghost" className="size-6" title="Norm kadroda sayma" aria-label={`${k.ad} ${k.soyad} norm kadroda sayma`} onClick={() => void onIsaretle(k, true)}>
                              <EyeOff className="size-3.5" />
                            </Button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Bu ay bu lokasyona atanmış çalışan yok.</p>
        )}
      </div>

      <Onay
        acik={silId !== null}
        kapat={() => setSilId(null)}
        baslik="Görev norm hedefi silinsin mi?"
        aciklama={`"${lokasyon.ad}" için "${silId?.ad ?? ""}" görev norm hedefi silinecek.`}
        onayla={async () => { if (silId) await gorevSil(silId.id); }}
      />
    </section>
  );
}

/** Geçici destek (ödünç işgücü) matrisi, bölgesel dengeleme önerileri ve kadro karar/rotasyon geçmişi. */
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowRight, History, Shuffle } from "lucide-react";
import type { NormKadroOzeti, NormKararKaydi } from "@bordro/db/tipler";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { hataMesaji } from "@/lib/bicim";
import { useVeriTazele } from "@/lib/tazele";
import { cn } from "@/lib/utils";
import { fmtTarih } from "./ortak";

export function DestekDengelemeSekmesi({
  veri,
  onLokasyonAc,
}: {
  veri: NormKadroOzeti;
  onLokasyonAc: (lokId: number) => void;
}) {
  const [gecmis, setGecmis] = useState<NormKararKaydi[]>([]);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState<string | null>(null);
  const istekRef = useRef(0);

  const yukle = useCallback(async () => {
    const no = ++istekRef.current;
    setYukleniyor(true);
    setHata(null);
    try {
      const r = await window.api["norm:kararGecmisi"](100);
      if (no === istekRef.current) setGecmis(r);
    } catch (e) {
      if (no === istekRef.current) {
        const msg = hataMesaji(e);
        setHata(msg);
        toast.error(msg);
      }
    } finally {
      if (no === istekRef.current) setYukleniyor(false);
    }
  }, []);

  useEffect(() => { void yukle(); }, [yukle]);
  useVeriTazele(yukle);

  const oneriler = veri.dengelemeOnerileri ?? [];
  const hareketler = veri.destekHareketleri ?? [];
  const netOzet = veri.lokasyonlar
    .filter((l) => (l.destekAlinanGun ?? 0) > 0 || (l.destekVerilenGun ?? 0) > 0)
    .sort((a, b) => Math.abs(b.netDestekGun ?? 0) - Math.abs(a.netDestekGun ?? 0));

  return (
    <div className="space-y-6">
      {/* Bölgesel Dengeleme Önerileri */}
      <section className="space-y-2">
        <div className="flex items-center gap-2">
          <Shuffle className="size-4 text-primary" />
          <h3 className="text-sm font-semibold">Bölgesel dengeleme / rotasyon önerileri ({oneriler.length})</h3>
        </div>
        <p className="text-xs text-muted-foreground">
          Aynı bölge, il veya birimdeki fazla kadrolu lokasyonlardan eksik kadrolu lokasyonlara otomatik eşleştirme önerileridir. Hiçbir değişiklik otomatik yapılmaz.
        </p>
        {oneriler.length ? (
          <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {oneriler.map((o, i) => (
              <article key={`${o.kaynakId}-${o.hedefId}-${i}`} className="rounded-lg border bg-card p-3 text-xs space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="outline" className="text-[10px]">
                    {o.eslesme === "BOLGE" ? "Aynı bölge" : o.eslesme === "IL" ? "Aynı il" : "Aynı birim"}
                  </Badge>
                  <Badge variant="secondary" className="text-[10px]">{o.onerilenKisi} kişi öneri</Badge>
                  {o.gorevAd && <Badge variant="outline" className="border-emerald-600/40 bg-emerald-600/10 text-[10px] text-emerald-700 dark:text-emerald-300">{o.gorevAd}</Badge>}
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" className="text-left hover:underline" onClick={() => onLokasyonAc(o.kaynakId)}>
                    <span className="block font-mono text-[10px] text-muted-foreground">{o.kaynakKod} ({o.kaynakFirmaKod})</span>
                    <span className="block font-medium">{o.kaynakAd}</span>
                    <span className="block text-[10px] text-rose-700 dark:text-rose-400">Fazla: +{o.kaynakFark}</span>
                  </button>
                  <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
                  <button type="button" className="text-left hover:underline" onClick={() => onLokasyonAc(o.hedefId)}>
                    <span className="block font-mono text-[10px] text-muted-foreground">{o.hedefKod} ({o.hedefFirmaKod})</span>
                    <span className="block font-medium">{o.hedefAd}</span>
                    <span className="block text-[10px] text-amber-700 dark:text-amber-400">Eksik: {o.hedefFark}</span>
                  </button>
                </div>
                <div className="flex items-center justify-between pt-1 border-t">
                  <span className="text-[11px] text-muted-foreground">{o.gerekce}</span>
                  <Button size="sm" variant="ghost" className="h-6 px-2 text-[11px]" onClick={() => onLokasyonAc(o.kaynakId)}>
                    Kaynağı aç
                  </Button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
            Bu ay için dengelenecek fazla/eksik lokasyon eşleşmesi bulunamadı.
          </div>
        )}
      </section>

      {/* Geçici Destek / Ödünç İşgücü Matrisi */}
      <section className="space-y-2">
        <h3 className="text-sm font-semibold">Geçici destek (ödünç işgücü) hareketleri ({hareketler.length})</h3>
        <p className="text-xs text-muted-foreground">
          PDKS basımlarında kişinin kart lokasyonu dışındaki lokasyonlarda çalıştığı günler hesaplanır.
        </p>
        {hareketler.length ? (
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="overflow-auto rounded-lg border lg:col-span-2 max-h-96">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-muted text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">Destek Veren</th>
                    <th className="px-3 py-2 text-left font-medium">Destek Alan</th>
                    <th className="px-3 py-2 text-right font-medium">Kişi</th>
                    <th className="px-3 py-2 text-right font-medium">Toplam Gün</th>
                    <th className="px-3 py-2 text-left font-medium">Kişiler</th>
                  </tr>
                </thead>
                <tbody>
                  {hareketler.map((h) => (
                    <tr key={`${h.kaynakId}-${h.hedefId}`} className="border-t align-top">
                      <td className="px-3 py-1.5">
                        <span className="font-mono text-muted-foreground">{h.kaynakKod}</span> {h.kaynakAd}
                      </td>
                      <td className="px-3 py-1.5">
                        <span className="font-mono text-muted-foreground">{h.hedefKod}</span> {h.hedefAd}
                      </td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{h.kisiSayisi}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums font-medium">{h.toplamGun}</td>
                      <td className="px-3 py-1.5 text-muted-foreground">
                        {h.kisiler.slice(0, 4).map((k) => `${k.ad} (${k.gun})`).join(", ")}
                        {h.kisiler.length > 4 && ` +${h.kisiler.length - 4} kişi`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="overflow-auto rounded-lg border max-h-96">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-muted text-muted-foreground">
                  <tr>
                    <th className="px-2.5 py-2 text-left font-medium">Lokasyon</th>
                    <th className="px-2.5 py-2 text-right font-medium">Alınan</th>
                    <th className="px-2.5 py-2 text-right font-medium">Verilen</th>
                    <th className="px-2.5 py-2 text-right font-medium">Net</th>
                  </tr>
                </thead>
                <tbody>
                  {netOzet.map((l) => (
                    <tr key={l.id} className="border-t">
                      <td className="px-2.5 py-1.5"><span className="font-mono text-muted-foreground">{l.kod}</span> {l.ad}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums text-emerald-700 dark:text-emerald-400">+{l.destekAlinanGun ?? 0}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums text-amber-700 dark:text-amber-400">-{l.destekVerilenGun ?? 0}</td>
                      <td className={cn("px-2.5 py-1.5 text-right tabular-nums font-medium", (l.netDestekGun ?? 0) > 0 && "text-emerald-700 dark:text-emerald-400", (l.netDestekGun ?? 0) < 0 && "text-amber-700 dark:text-amber-400")}>
                        {(l.netDestekGun ?? 0) > 0 ? `+${l.netDestekGun}` : (l.netDestekGun ?? 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
            Bu ayda lokasyonlar arası geçici destek (farklı lokasyon PDKS basımı) kaydı yok.
          </div>
        )}
      </section>

      {/* Geçmiş Kadro Kararları ve Kalıcı Rotasyonlar */}
      <section className="space-y-2">
        <div className="flex items-center gap-2">
          <History className="size-4 text-primary" />
          <h3 className="text-sm font-semibold">Kadro önerisi kararları ve rotasyon geçmişi</h3>
        </div>
        <div className="overflow-auto rounded-lg border max-h-96">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-muted text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Tarih</th>
                <th className="px-3 py-2 text-left font-medium">Personel</th>
                <th className="px-3 py-2 text-left font-medium">Hareket</th>
                <th className="px-3 py-2 text-left font-medium">İşlem</th>
                <th className="px-3 py-2 text-left font-medium">Açıklama</th>
                <th className="px-3 py-2 text-left font-medium">Kullanıcı</th>
              </tr>
            </thead>
            <tbody>
              {yukleniyor ? (
                <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">Yükleniyor…</td></tr>
              ) : hata ? (
                <tr><td colSpan={6} className="p-6 text-center text-destructive">{hata} <Button size="sm" variant="outline" className="ml-2" onClick={() => void yukle()}>Yeniden dene</Button></td></tr>
              ) : gecmis.length ? gecmis.map((r) => (
                <tr key={`${r.tur}-${r.id}`} className="border-t">
                  <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{fmtTarih(r.tarih)}</td>
                  <td className="px-3 py-1.5 font-medium">
                    {r.personelAd}
                    <span className="ml-1.5 text-muted-foreground">{r.firmaKod}{r.sicil ? ` · ${r.sicil}` : ""}</span>
                  </td>
                  <td className="px-3 py-1.5 text-muted-foreground">
                    {r.eskiLokasyon ? `${r.eskiLokasyon} → ` : ""}<span className="text-foreground">{r.yeniLokasyon ?? "—"}</span>
                  </td>
                  <td className="px-3 py-1.5">
                    <Badge variant="outline" className="text-[10px]">{r.karar === "ONAY" ? "Onaylandı" : r.karar === "RET" ? "Reddedildi" : "Rotasyon"}</Badge>
                  </td>
                  <td className="px-3 py-1.5 text-muted-foreground">{r.aciklama ?? "—"}</td>
                  <td className="px-3 py-1.5 text-muted-foreground">{r.kullanici}</td>
                </tr>
              )) : (
                <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">Henüz karar veya rotasyon kaydı yok.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

/**
 * Karşılaştır sekmesi: Zirve'nin ürettiği ya da kuruma verilmiş XML ile bordrodan üretilen e-Bildirge verisi kişi kişi karşılaştırılır.
 * Dosya yalnız tarayıcıda okunur; sunucuya gönderilmez ve saklanmaz.
 */
import { useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { FileCode2, TriangleAlert, X } from "lucide-react";
import { toast } from "sonner";
import { beyanKarsilastir, beyanXmlOku, xmlMetni, type BeyanFarki, type OkunanDosya } from "@bordro/db/beyanname-karsilastir";
import type { AphbVerisi } from "../../../../shared/api";
import { hataMesaji, tl } from "@/lib/bicim";
import { cn } from "@/lib/utils";

const DURUM_RENGI = { "FARKLI": "by-pill-am10", "YALNIZ BORDRO": "by-pill-ro10", "YALNIZ DOSYA": "by-pill-ro10" } as const;
const DURUM_ADI = { "FARKLI": "Farklı", "YALNIZ BORDRO": "Dosyada yok", "YALNIZ DOSYA": "Bordroda yok" } as const;
type Durum = keyof typeof DURUM_ADI;

const deger = (f: BeyanFarki, v: string) => {
  if (!v) return "boş";
  if (f.alan === "pek" || f.alan === "primIkramiye") return tl(v);
  return f.alan === "girisGun" || f.alan === "cikisGun" ? `${v.slice(0, 2)}.${v.slice(2)}` : v;
};

export function Karsilastir({ aphblar, dosyalar, setDosyalar }: { aphblar: AphbVerisi[]; /** Ekranda tutulur: sekme değişince dosyalar kaybolmaz */ dosyalar: OkunanDosya[]; setDosyalar: Dispatch<SetStateAction<OkunanDosya[]>> }) {
  const [suzgec, setSuzgec] = useState<Durum | null>(null);
  const sonuc = useMemo(() => (dosyalar.length && aphblar.length ? beyanKarsilastir(aphblar, dosyalar) : null), [aphblar, dosyalar]);

  const sec = async (liste: FileList | null) => {
    const yeni: OkunanDosya[] = [];
    for (const f of liste ?? []) {
      try { yeni.push(beyanXmlOku(f.name, xmlMetni(new Uint8Array(await f.arrayBuffer())))); }
      catch (e) { toast.error(hataMesaji(e)); }
    }
    if (yeni.length) setDosyalar((o) => [...o.filter((x) => !yeni.some((y) => y.ad === x.ad)), ...yeni]);
  };

  const satirlar = sonuc?.satirlar.filter((s) => !suzgec || s.durum === suzgec) ?? [];
  const sayi = (d: Durum) => sonuc?.satirlar.filter((s) => s.durum === d).length ?? 0;
  return (
    <div className="space-y-3">
      <div className="by-bg-surface by-border space-y-3 rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className="by-accent inline-flex cursor-pointer focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold hover:opacity-90">
            <FileCode2 className="h-3.5 w-3.5" /> XML dosyası seç
            <input type="file" accept=".xml" multiple className="sr-only" onChange={(e) => { void sec(e.target.files); e.target.value = ""; }} />
          </label>
          <span className="by-text-muted text-xs">Zirve'den alınan ya da kuruma verilmiş e-Bildirge veya MuhSGK XML'i. Birden çok şube dosyası birlikte seçilebilir. Dosya bu bilgisayardan çıkmaz.</span>
        </div>
        {!!dosyalar.length && (
          <div className="flex flex-wrap gap-1.5">
            {dosyalar.map((d) => (
              <span key={d.ad} className="by-bg-elevated by-border by-text-2 inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px]">
                {d.ad} · {d.bicim} · {d.satirlar.length} kişi
                <button type="button" aria-label={`${d.ad} dosyasını çıkar`} onClick={() => setDosyalar((o) => o.filter((x) => x !== d))} className="by-hover-text"><X className="h-3 w-3" /></button>
              </span>
            ))}
          </div>
        )}
        {sonuc?.uyarilar.map((u) => <p key={u} className="by-t-am flex gap-1.5 text-xs"><TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" />{u}</p>)}
      </div>

      {sonuc && (
        <>
          <div className="by-bg-surface by-border overflow-hidden rounded-xl">
            <table className="by-plain w-full text-left text-xs">
              <thead className="by-bg-elevated-50 by-border-b by-text-muted text-[10.5px] uppercase">
                <tr><th className="px-4 py-2">Toplam</th><th className="px-4 py-2 text-right">Bordro</th><th className="px-4 py-2 text-right">Dosya</th><th className="px-4 py-2 text-right">Fark</th></tr>
              </thead>
              <tbody className="by-divide-tr">
                {([["Kişi", sonuc.bordro.kisi, sonuc.dosya.kisi, false], ["Prim günü", sonuc.bordro.gun, sonuc.dosya.gun, false], ["PEK", Number(sonuc.bordro.pek), Number(sonuc.dosya.pek), true]] as Array<[string, number, number, boolean]>).map(([ad, b, d, p]) => {
                  const y = (n: number) => (p ? tl(n) : n.toLocaleString("tr-TR"));
                  const fark = Math.round((b - d) * 100) / 100;
                  return (
                    <tr key={ad}>
                      <td className="by-text px-4 py-2 font-medium">{ad}</td><td className="num by-text-2 px-4 py-2 text-right">{y(b)}</td><td className="num by-text-2 px-4 py-2 text-right">{y(d)}</td>
                      <td className={cn("num px-4 py-2 text-right font-semibold", fark ? "by-t-ro" : "by-text-muted")}>{y(fark)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="by-bg-surface by-border overflow-hidden rounded-xl">
            <div className="by-bg-elevated-60 by-border-b flex flex-wrap items-center gap-1.5 px-4 py-2.5 text-xs">
              <span className="by-t-em mr-2 font-medium">{sonuc.ayni} kişi aynı</span>
              {(Object.keys(DURUM_ADI) as Durum[]).map((d) => (
                <button key={d} type="button" aria-pressed={suzgec === d} onClick={() => setSuzgec((o) => (o === d ? null : d))}
                  className={cn("by-border rounded-md px-2.5 py-1", suzgec === d ? "by-accent font-semibold" : "by-text-2 by-hover-bg-subtle")}>{DURUM_ADI[d]} ({sayi(d)})</button>
              ))}
            </div>
            {satirlar.length ? (
              <div className="max-h-[520px] overflow-auto">
                <table className="by-plain w-full text-left text-xs">
                  <thead className="by-bg-elevated-50 by-border-b by-text-muted text-[10.5px] uppercase">
                    <tr><th className="px-4 py-2">Şube</th><th className="px-4 py-2">Kişi</th><th className="px-4 py-2">Durum</th><th className="px-4 py-2">Farklar (bordro → dosya)</th></tr>
                  </thead>
                  <tbody className="by-divide-tr">
                    {satirlar.map((s, i) => (
                      <tr key={i}>
                        <td className="by-text-2 px-4 py-2">{s.sube}</td>
                        <td className="by-text px-4 py-2 font-medium">{s.ad}<div className="num by-text-muted font-normal">{s.tckno || "TC yok"}</div></td>
                        <td className="px-4 py-2"><span className={cn("whitespace-nowrap rounded px-1.5 py-0.5", DURUM_RENGI[s.durum])}>{DURUM_ADI[s.durum]}</span></td>
                        <td className="by-text-2 px-4 py-2">
                          {s.farklar.map((f) => <div key={f.alan}>{f.ad}: <span className="num">{deger(f, f.bordro)} → <b>{deger(f, f.dosya)}</b></span></div>)}
                          {!s.farklar.length && <span className="num">PEK {tl(s.pekBordro ?? s.pekDosya ?? 0)}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="by-text-muted px-4 py-6 text-center text-xs">{sonuc.satirlar.length ? "Bu süzgeçte satır yok." : sonuc.dosya.kisi ? "Fark yok." : "Karşılaştırılacak satır yok."}</p>}
          </div>
        </>
      )}
    </div>
  );
}

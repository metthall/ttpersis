/** Yan hak kayıt penceresi: alanlar `YANHAK_ALANLARI` tanımından çizilir (sunucu aynı tanımla denetler). */
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { yanHakAlaniGecerli, YANHAK_ALANLARI, type YanHakAyi, type YanHakTablosu } from "@bordro/db/yan-hak-kayit";
import { PersonelSecici } from "@/components/PersonelSecici";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { hataMesaji } from "@/lib/bicim";
import { useCalisma } from "../../calisma";
import { bagliSecenekler, formdanKayda, kayittanForma } from "./yanHakGorunum";

export interface YhFormIstegi { tablo: YanHakTablosu; ad: string; id: number | null; ilk: object; sabit?: Record<string, string> }

export function YanHakFormu({ istek, v, kapat, bitti }: { istek: YhFormIstegi; v: YanHakAyi; kapat: () => void; bitti: () => unknown }) {
  const { firmalar } = useCalisma();
  const { tablo, id, sabit = {} } = istek;
  const [d, setD] = useState<Record<string, string>>(() => ({ ...kayittanForma(tablo, istek.ilk), ...sabit }));
  const [mesgul, setMesgul] = useState(false);
  const yaz = (alan: string, deger: string | null) => setD((x) => ({ ...x, [alan]: deger ?? "" }));
  const kisiler = useMemo(() => v.kisiler.map((k) => ({ id: k.personelId, ad: k.ad, soyad: "", firma_id: k.firmaId, isten_cikis: k.cikis, sicil_no: k.sicilNo })), [v.kisiler]);
  const kodlar = useMemo(() => new Map(firmalar.map((f) => [f.id, f.kod])), [firmalar]);
  const kaydet = async () => {
    setMesgul(true);
    try { await window.api["yanhak:kaydet"](tablo, id, formdanKayda(tablo, d)); toast.success("Kaydedildi"); kapat(); await bitti(); }
    catch (e) { toast.error(hataMesaji(e)); } finally { setMesgul(false); }
  };
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{istek.ad}: {id ? "düzenle" : "yeni"}</DialogTitle><DialogDescription>Yıldızlı alanlar gereklidir.</DialogDescription></DialogHeader>
        <form id="yh-form" className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void kaydet(); }}>
          {YANHAK_ALANLARI[tablo].filter((a) => !(a.alan in sabit) && yanHakAlaniGecerli(a, d.tur)).map((a) => {
            const kimlik = `yh-${a.alan}`, deger = d[a.alan] ?? "";
            return (
              <div key={a.alan} className={a.tip === "uzun" || a.tip === "personel" ? "space-y-1 sm:col-span-2" : "space-y-1"}>
                <Label htmlFor={kimlik} className="text-xs">{a.ad}{a.zorunlu && " *"}</Label>
                {a.tip === "personel" ? <PersonelSecici personeller={kisiler} deger={deger ? Number(deger) : null} degisti={(x) => yaz(a.alan, x === null ? null : String(x))} firmaKodlari={kodlar} />
                  : a.tip === "firma" ? <Secim id={kimlik} deger={deger || null} degisti={(x) => yaz(a.alan, x)} secenekler={firmalar.map((f) => ({ deger: String(f.id), etiket: `${f.kod} · ${f.unvan}` }))} bos={a.zorunlu ? undefined : "Tüm firmalar"} yerTutucu="Firma seçin" />
                    : a.tip === "secim" ? <Secim id={kimlik} deger={deger || null} degisti={(x) => yaz(a.alan, x)} secenekler={a.secenekler ?? []} bos={a.zorunlu ? undefined : "Seçilmedi"} yerTutucu="Seçin" />
                      : a.tip === "bagli" ? <Secim id={kimlik} deger={deger || null} degisti={(x) => yaz(a.alan, x)} secenekler={bagliSecenekler(v, a.alan)} yerTutucu="Seçin" devreDisi={id !== null} aramali />
                        : a.tip === "uzun" ? <Textarea id={kimlik} rows={2} value={deger} onChange={(e) => yaz(a.alan, e.target.value)} />
                          : <Input id={kimlik} className="h-8" type={a.tip === "tarih" ? "date" : "text"} inputMode={a.tip === "tutar" ? "decimal" : a.tip === "sayi" ? "numeric" : undefined} required={a.zorunlu} value={deger} onChange={(e) => yaz(a.alan, e.target.value)} />}
                {a.ipucu && <p className="text-[11px] text-muted-foreground">{a.ipucu}</p>}
              </div>
            );
          })}
        </form>
        <DialogFooter><Button variant="outline" size="sm" onClick={kapat}>Vazgeç</Button><Button size="sm" type="submit" form="yh-form" disabled={mesgul}>{mesgul ? "Kaydediliyor…" : "Kaydet"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

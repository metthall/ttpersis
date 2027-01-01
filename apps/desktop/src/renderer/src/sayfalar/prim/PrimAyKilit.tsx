/** Düzenleme yetkileri aya aittir; ayı açmak dış kaynakları yeniden almaz. */
import { useState } from "react";
import { LockKeyhole, Pencil } from "lucide-react";
import { toast } from "sonner";
import type { PrimAyi, PrimDuzenlemeAlani } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { hataMesaji } from "@/lib/bicim";
import { islemIzni } from "@/lib/alan-izin";
import { useSaltOkunur } from "../../uygulama";

const ALANLAR: Array<[PrimDuzenlemeAlani, string, string]> = [
  ["veriler", "Prim verileri", "Kadro, mağazalar, bölge müdürleri, satış, kota, elle düzeltmeler ve ödeme paylaşımı"],
  ["parametreler", "Hesap parametreleri", "Yalnız bu ayın oran, tutar, basamak ve sınırları"],
  ["gonderim", "Bordroya gönderim", "Öneri gönderme ve bekleyen öneriyi geri çekme"],
];
export function PrimAyKilit({ veri, veriYetkisi, parametreYetkisi, gonderimYetkisi, yenile, kayitsizDegisiklik }: {
  veri: PrimAyi; veriYetkisi: boolean; parametreYetkisi: boolean; gonderimYetkisi: boolean; yenile: () => Promise<void>;
  kayitsizDegisiklik?: boolean;
}) {
  const [acik, setAcik] = useState(false), [mesgul, setMesgul] = useState(false);
  const saltOkunur = useSaltOkunur();
  const [alanlar, setAlanlar] = useState<PrimDuzenlemeAlani[]>(["veriler"]);
  const m = veri.ayModu, duzenleme = m.acikAlanlar.length > 0;
  const acabilir = (a: PrimDuzenlemeAlani) => !saltOkunur && (a === "veriler" ? veriYetkisi && islemIzni("prim.yaz") : a === "parametreler" ? parametreYetkisi && islemIzni("prim.parametre") : gonderimYetkisi && islemIzni("prim.gonder"));
  const yetkili = acabilir("veriler");
  const kaydet = async (secim: PrimDuzenlemeAlani[]) => {
    if (!yetkili || secim.some(a => !acabilir(a))) { toast.error("Seçilen bölümü düzenlemeye açma yetkiniz yok"); return; }
    if (kayitsizDegisiklik && !window.confirm("Kaydedilmemiş parametre değişiklikleri var. Kaydetmeden mod değiştirmek ve bu taslağı bırakmak istiyor musunuz?")) return;
    setMesgul(true);
    try {
      await window.api["prim:ayModu"](veri.yil, veri.ay, secim, m.surum);
      setAcik(false); await yenile(); toast.success(secim.length ? "Seçilen bölümler yalnız bu ay için düzenlemeye açıldı" : "Ay kilitlendi; kaynak değişiklikleri bu ayı etkilemez");
    } catch (e) { toast.error(hataMesaji(e)); } finally { setMesgul(false); }
  };
  return <>
    <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/30 px-3 py-2 text-xs" data-prim-ay-kilit>
      {duzenleme ? <Pencil className="size-4" /> : <LockKeyhole className="size-4" />}
      <div className="min-w-48 flex-1">
        <b>{duzenleme ? "Düzenleme modu" : "Görüntüleme modu"}</b>
        <p className="text-muted-foreground">{!m.yalitilmis
          ? "Bu eski ay henüz bağımsızlaştırılmadı. İlk açma veya kilitlemede mevcut kaynak bilgileri bu aya kopyalanır."
          : duzenleme ? `Açık bölümler: ${ALANLAR.filter(([a]) => m.acikAlanlar.includes(a)).map(([, ad]) => ad).join(", ")}. Diğer aylar ve kaynaklar değişmez.`
          : `Bu ayın verileri ve parametreleri saklıdır.${m.kilitZamani ? ` Kilitleyen: ${m.kilitleyen}, ${new Date(m.kilitZamani).toLocaleString("tr-TR")}.` : ""}`}</p>
      </div>
      {yetkili && <>
        <Button size="sm" variant="outline" disabled={mesgul} onClick={() => { setAlanlar(m.acikAlanlar.length ? m.acikAlanlar.filter(acabilir) : [veriYetkisi ? "veriler" : parametreYetkisi ? "parametreler" : "gonderim"]); setAcik(true); }}> {duzenleme ? "Açık bölümleri seç" : "Düzenleme modunu aç"}</Button>
        {(duzenleme || !m.yalitilmis) && <Button size="sm" variant="outline" disabled={mesgul} onClick={() => void kaydet([])}><LockKeyhole /> Ayı kilitle</Button>}
      </>}
    </div>
    <Dialog open={acik} onOpenChange={setAcik}><DialogContent><DialogHeader>
      <DialogTitle>Bu ayda neler düzenlenecek?</DialogTitle>
      <DialogDescription>Seçilen bölümler yalnız bu ayda açılır. Ayı yeniden açmak güncel grupları, ücretleri veya satışları kendiliğinden getirmez; kaynak yenileme işlemini ayrıca seçersiniz.</DialogDescription>
    </DialogHeader><div className="space-y-3">
      {ALANLAR.map(([a, ad, aciklama]) => <label key={a} className="flex items-start gap-3 rounded border p-3 text-sm">
        <input type="checkbox" className="mt-1" checked={alanlar.includes(a)} disabled={mesgul || !acabilir(a)} onChange={e => setAlanlar(l => e.target.checked ? [...l, a] : l.filter(x => x !== a))} />
        <span><b>{ad}</b><span className="block text-xs text-muted-foreground">{aciklama}</span></span>
      </label>)}
    </div><DialogFooter><Button variant="outline" onClick={() => setAcik(false)}>Vazgeç</Button><Button disabled={mesgul || !alanlar.length || alanlar.some(a => !acabilir(a))} onClick={() => void kaydet(alanlar)}>Seçilen bölümleri aç</Button></DialogFooter></DialogContent></Dialog>
  </>;
}

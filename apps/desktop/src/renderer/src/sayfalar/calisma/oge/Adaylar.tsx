/** Aday panosu: başvurudan işe alıma aşamalar; kartı sürükleyerek (ya da menüyle) aşama değiştirin. Aday verisi kişisel veridir: TC/IBAN/ücret yazmayın. */
import { useState } from "react";
import { Plus, Star, Trash2, UserPlus } from "lucide-react";
import type { CalismaAlaniIci, CalismaOge } from "../../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Onay } from "@/components/Onay";
import { cn } from "@/lib/utils";
import { useCalisma } from "../../../calisma";
import { islemIzni } from "../../../lib/alan-izin";
import { useOgeler } from "./ortak";

const ASAMALAR = [["BASVURU", "Başvuru"], ["GORUSME", "Görüşme"], ["TEKLIF", "Teklif"], ["ISE_ALINDI", "İşe alındı"], ["RED", "Red"]] as const;

export default function Adaylar({ ic }: { ic: CalismaAlaniIci }) {
  const { liste, kaydet, sil } = useOgeler(ic, "ADAY");
  const [yeni, setYeni] = useState({ baslik: "", pozisyon: "" });
  const [sec, setSec] = useState<CalismaOge | null>(null);
  const [tasi, setTasi] = useState<number | null>(null);
  const [kartOnay, setKartOnay] = useState<CalismaOge | null>(null);
  const { adaydanIseAlAc } = useCalisma();
  const kartIzni = islemIzni("personel.iseGiris");
  const asama = (o: CalismaOge, durum: string) => o.durum !== durum && kaydet({ id: o.id, baslik: o.baslik, durum, tarih: o.tarih, veri: o.veri, surum: o.surum });
  const ekle = async () => { if (yeni.baslik.trim() && await kaydet({ baslik: yeni.baslik.trim(), durum: "BASVURU", veri: { pozisyon: yeni.pozisyon } })) setYeni({ baslik: "", pozisyon: "" }); };
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        {ic.duzenle && <>
          <Input className="w-52" placeholder="Aday adı" value={yeni.baslik} onChange={(e) => setYeni({ ...yeni, baslik: e.target.value })} onKeyDown={(e) => e.key === "Enter" && void ekle()} />
          <Input className="w-52" placeholder="Pozisyon" value={yeni.pozisyon} onChange={(e) => setYeni({ ...yeni, pozisyon: e.target.value })} onKeyDown={(e) => e.key === "Enter" && void ekle()} />
          <Button size="sm" onClick={() => void ekle()} disabled={!yeni.baslik.trim()}><Plus className="size-3.5" /> Aday ekle</Button>
        </>}
        <span className="text-xs text-muted-foreground">Aday bilgisi kişisel veridir; TC, IBAN ve ücret yazmayın.</span>
      </div>
      <div className="grid grid-cols-5 gap-3">
        {ASAMALAR.map(([k, ad]) => (
          <div key={k} data-sutun={k} onDragOver={(e) => ic.duzenle && e.preventDefault()}
            onDrop={() => { const o = (liste ?? []).find((x) => x.id === tasi); setTasi(null); if (o) void asama(o, k); }}
            className="min-h-64 rounded-md border bg-card/60 p-2">
            <div className="mb-2 flex items-center justify-between text-xs font-medium uppercase tracking-wide text-muted-foreground"><span>{ad}</span><span>{(liste ?? []).filter((o) => o.durum === k).length}</span></div>
            <div className="space-y-2">
              {(liste ?? []).filter((o) => o.durum === k).map((o) => (
                <div key={o.id} draggable={ic.duzenle} onDragStart={() => setTasi(o.id)} onClick={() => setSec(o)} className={cn("cursor-pointer rounded border bg-card p-2 shadow-sm hover:border-primary", sec?.id === o.id && "border-primary")}>
                  <div className="font-medium">{o.baslik}</div>
                  <div className="text-xs text-muted-foreground">{o.veri?.pozisyon || "—"}</div>
                  {o.veri?.puan > 0 && <div className="mt-1 flex">{Array.from({ length: o.veri.puan }).map((_, i) => <Star key={i} className="size-3 fill-primary text-primary" />)}</div>}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      {sec && (() => {
        const o = (liste ?? []).find((x) => x.id === sec.id) ?? sec;
        return <Ayrinti key={`${o.id}-${o.surum}`} o={o} duzenle={ic.duzenle} kaydet={async (v, b) => { if (await kaydet({ id: o.id, baslik: b, durum: o.durum, tarih: o.tarih, veri: v, surum: o.surum })) setSec(null); }} sil={() => { void sil(o.id); setSec(null); }} kartAc={o.durum === "ISE_ALINDI" && kartIzni ? () => setKartOnay(o) : undefined} kapat={() => setSec(null)} />;
      })()}
      <Onay acik={!!kartOnay} kapat={() => setKartOnay(null)} baslik="Personel kartı açılsın mı?" onayMetni="Kartı aç"
        aciklama={`"${kartOnay?.baslik ?? ""}" için Personel Listesi'nde işe giriş penceresi ad, soyad ve görev (${kartOnay?.veri?.pozisyon || "boş"}) dolu açılır. Siz kaydedene kadar personel kaydı oluşmaz.`}
        onayla={() => { if (!kartOnay) return; const p = kartOnay.baslik.trim().split(/\s+/); const soyad = p.length > 1 ? p.pop()! : ""; adaydanIseAlAc({ ad: p.join(" "), soyad, gorev: String(kartOnay.veri?.pozisyon ?? "") }); setKartOnay(null); }} />
    </div>
  );
}

function Ayrinti({ o, duzenle, kaydet, sil, kapat, kartAc }: { o: CalismaOge; duzenle: boolean; kaydet: (v: object, baslik: string) => void; sil: () => void; kapat: () => void; kartAc?: () => void }) {
  const [v, setV] = useState({ pozisyon: o.veri?.pozisyon ?? "", kaynak: o.veri?.kaynak ?? "", iletisim: o.veri?.iletisim ?? "", puan: o.veri?.puan ?? 0, not: o.veri?.not ?? "" });
  const [baslik, setBaslik] = useState(o.baslik);
  return (
    <fieldset disabled={!duzenle} className="max-w-3xl space-y-2 rounded-md border bg-card p-3">
      <div className="grid grid-cols-2 gap-2">
        <Input value={baslik} onChange={(e) => setBaslik(e.target.value)} aria-label="Aday adı" />
        <Input value={v.pozisyon} onChange={(e) => setV({ ...v, pozisyon: e.target.value })} placeholder="Pozisyon" />
        <Input value={v.kaynak} onChange={(e) => setV({ ...v, kaynak: e.target.value })} placeholder="Kaynak (ilan, tavsiye...)" />
        <Input value={v.iletisim} onChange={(e) => setV({ ...v, iletisim: e.target.value })} placeholder="İletişim notu" />
      </div>
      <div className="flex items-center gap-1 text-xs text-muted-foreground">Puan:
        {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" aria-label={`${n} yıldız`} onClick={() => setV({ ...v, puan: v.puan === n ? 0 : n })}><Star className={cn("size-4", n <= v.puan ? "fill-primary text-primary" : "")} /></button>)}
      </div>
      <Textarea rows={3} value={v.not} onChange={(e) => setV({ ...v, not: e.target.value })} placeholder="Görüşme notları" />
      <div className="flex gap-2">
        {duzenle && <Button size="sm" onClick={() => kaydet(v, baslik.trim() || o.baslik)}>Kaydet</Button>}
        <Button size="sm" variant="outline" type="button" onClick={kapat}>Kapat</Button>
        {kartAc && <Button size="sm" variant="outline" type="button" onClick={kartAc}><UserPlus className="size-3.5" /> Personel kartı aç</Button>}
        <span className="flex-1" />
        {duzenle && <Button size="sm" variant="outline" type="button" className="text-destructive" onClick={sil}><Trash2 className="size-3.5" /> Sil</Button>}
      </div>
    </fieldset>
  );
}

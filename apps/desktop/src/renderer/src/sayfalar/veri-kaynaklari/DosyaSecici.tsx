/** Sunucunun disklerinden ya da ağdaki paylaşımdan dosya/klasör seçme penceresi. */
import { useEffect, useRef, useState } from "react";
import { ArrowUp, FileSpreadsheet, FileText, FolderOpen, HardDrive, Loader2, Network } from "lucide-react";
import type { VeriKaynagiGirdi, VeriKaynagiOge, VeriKaynagiSurucu } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { agYolu, gercekYol, okunanHedef, ustKlasor } from "./ortak";

export function DosyaSecici({ girdi, id, gizliVar, suruculer, degistir, sec, klasorSec, kapat }: {
  girdi: VeriKaynagiGirdi; id?: number; gizliVar: boolean; suruculer: VeriKaynagiSurucu[];
  /** Ağ kullanıcı adı ve parolası formla ortaktır. */
  degistir: (p: { kullanici?: string | null; gizli?: string }) => void; sec: (yol: string) => void;
  /** Bulunulan klasörün kendisini seçer (SGK rapor kaynağında kaynak türü ne olursa olsun klasör seçilir). */
  klasorSec: (yol: string) => void; kapat: () => void;
}) {
  const sgk = okunanHedef(girdi.hedef);
  const klasorMu = girdi.tur === "KLASOR" || sgk;
  const [yol, setYol] = useState("");
  const [adres, setAdres] = useState("");
  const [ogeler, setOgeler] = useState<VeriKaynagiOge[]>([]);
  const [hata, setHata] = useState<string | null>(null);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [bagli, setBagli] = useState<string | null>(null);
  const sira = useRef(0);

  const git = async (hedef: string) => {
    const y = gercekYol(hedef, suruculer), no = ++sira.current;
    setYol(y); setAdres(y); setOgeler([]); setHata(null); setBagli(null); setYukleniyor(true);
    try {
      const g = agYolu(y) && girdi.ayar.kullanici ? { ...girdi, ad: girdi.ad || "Yeni kaynak", tur: "KLASOR" as const, klasor: y, desen: "*", gizli: girdi.gizli || null } : undefined;
      const r = await window.api["vk:gozat"](y, g, id);
      if (no === sira.current) { setOgeler(r); setBagli(y ? `Bağlandı: ${r.filter((o) => o.klasor).length} klasör, ${r.filter((o) => !o.klasor).length} dosya görünüyor${r.length >= 500 ? " (ilk 500)" : ""}.` : null); }
    } catch (e) { if (no === sira.current) setHata(hataMesaji(e)); }
    finally { if (no === sira.current) setYukleniyor(false); }
  };
  useEffect(() => { void git(girdi.klasor ?? ""); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- açılışta bir kez

  const satir = "flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted";
  const enter = (f: () => void) => (e: React.KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); f(); } };
  return (
    <Dialog open onOpenChange={(a) => { if (!a) kapat(); }}>
      <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{klasorMu ? "Klasör seçin" : "Dosya seçin"}</DialogTitle>
          <DialogDescription>Burada kendi bilgisayarınız değil, sunucu PC'nin diskleri ve ağ sürücüleri görünür.</DialogDescription>
        </DialogHeader>
        <div className="flex gap-1">
          <Button type="button" size="sm" variant="outline" disabled={!yol} onClick={() => void git(ustKlasor(yol))}><ArrowUp /> Üst klasör</Button>
          <Input aria-label="Adres" className="font-mono text-xs" value={adres} placeholder="Adres yapıştırın: \\bilgisayar\paylasim" onChange={(e) => setAdres(e.target.value)} onKeyDown={enter(() => void git(adres))} />
          <Button type="button" size="sm" variant="outline" onClick={() => void git(adres)}>Git</Button>
        </div>
        {agYolu(yol) && (
          <div className="flex flex-wrap items-end gap-2 text-xs">
            <label className="flex-1 space-y-1"><span>O bilgisayarın ya da NAS'ın kullanıcı adı</span><Input value={String(girdi.ayar.kullanici ?? "")} onChange={(e) => degistir({ kullanici: e.target.value || null })} /></label>
            <label className="flex-1 space-y-1"><span>Parola</span><Input type="password" autoComplete="new-password" value={girdi.gizli ?? ""} placeholder={gizliVar ? "Kayıtlı" : ""} onChange={(e) => degistir({ gizli: e.target.value })} onKeyDown={enter(() => void git(yol))} /></label>
            <Button type="button" size="sm" variant="outline" disabled={yukleniyor} onClick={() => void git(yol)}>Bağlan</Button>
          </div>
        )}
        {bagli && <p role="status" className="text-xs text-emerald-700 dark:text-emerald-400">{bagli}</p>}
        <div className="h-72 overflow-auto rounded border p-1">
          {yukleniyor && <p className="flex items-center gap-2 p-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Açılıyor</p>}
          {hata && <p role="alert" className="p-2 text-sm text-destructive">{hata}</p>}
          {!yol && suruculer.map((s) => <button key={s.harf} type="button" className={satir} onClick={() => void git(s.yol)}><Network className="size-4 text-muted-foreground" />{s.harf}<span className="truncate text-xs text-muted-foreground">{s.yol}</span></button>)}
          {ogeler.filter((o) => o.klasor || !klasorMu).map((o) => { const I = !o.klasor ? (/\.(xlsx|xlsm|xlsb|xls|ods|csv|tsv)$/i.test(o.ad) ? FileSpreadsheet : FileText) : yol ? FolderOpen : HardDrive; return (
            <button key={o.yol} type="button" className={satir} onClick={() => (o.klasor ? void git(o.yol) : sec(o.yol))}><I className="size-4 shrink-0 text-muted-foreground" />{o.ad}</button>); })}
          {!yukleniyor && !hata && !ogeler.some((o) => o.klasor || !klasorMu) && (yol || !suruculer.length) && <p className="p-2 text-sm text-muted-foreground">{klasorMu ? "İçinde başka klasör yok." : girdi.hedef === null || sgk ? "Burada uygun dosya yok." : "Burada Excel ya da tablo dosyası yok."}</p>}
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={kapat}>Vazgeç</Button>
          {klasorMu && <Button type="button" size="sm" disabled={!yol || yukleniyor || !!hata} onClick={() => klasorSec(yol)}>Bu klasörü seç</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

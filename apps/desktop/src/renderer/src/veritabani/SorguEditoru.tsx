/**
 * SQL sorgu ekranı: salt okunur çalıştırma (Ctrl+Enter; seçili metin varsa yalnız o), `:parametre` girişleri,
 * sonuç tablosu ve şablon olarak kaydetme / güncelleme / silme.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Copy, Loader2, Play, Save, Trash2 } from "lucide-react";
import { sqlCozumle } from "@bordro/db/sql";
import type { SorguSablonu, SorguSonucu } from "../../../shared/api";
import { Onay } from "@/components/Onay";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { hataMesaji } from "@/lib/bicim";
import { useSaltOkunur } from "../uygulama";
import { useDb, yeniAnahtar } from "./baglam";
import { SonucTablosu } from "./SonucTablosu";

const SINIR = 5000;

export function SorguEditoru({ sablonId, ilkSql }: { sablonId?: number; ilkSql?: string }) {
  const { sablonlar, yenile, sec } = useDb();
  const saltOkunur = useSaltOkunur();
  const sablon = sablonId ? sablonlar.find((s) => s.id === sablonId) ?? null : null;
  const [sql, setSql] = useState(sablon?.sql ?? ilkSql ?? "SELECT *\nFROM v_personel\nLIMIT 100");
  const [degerler, setDegerler] = useState<Record<string, string>>({});
  const [sonuc, setSonuc] = useState<SorguSonucu | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [calisiyor, setCalisiyor] = useState(false);
  const [kayitAcik, setKayitAcik] = useState<"yeni" | "kopya" | null>(null);
  const [silAcik, setSilAcik] = useState(false);
  const alan = useRef<HTMLTextAreaElement>(null);

  const parametreler = useMemo(() => sqlCozumle(sql).parametreler, [sql]);
  const degisti = sablon ? sablon.sql !== sql : false;

  useEffect(() => { alan.current?.focus(); }, []);

  async function calistir() {
    const t = alan.current;
    const secili = t && t.selectionEnd > t.selectionStart ? sql.slice(t.selectionStart, t.selectionEnd) : sql;
    setCalisiyor(true);
    setHata(null);
    try {
      setSonuc(await window.api["db:sorgu"](secili, degerler, SINIR));
    } catch (e) {
      setSonuc(null);
      setHata(hataMesaji(e));
    } finally {
      setCalisiyor(false);
    }
  }

  async function guncelle() {
    if (!sablon) return;
    try {
      await window.api["kayit:guncelle"]("sorgu_sablonu", sablon.id, { sql });
      await yenile();
      toast.success("Şablon güncellendi");
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  }

  return (
    <div className="flex h-full flex-col gap-3 p-6">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-semibold">
            {sablon ? sablon.ad : "Yeni SQL sorgusu"}{degisti && <span className="text-muted-foreground"> •</span>}
          </h2>
          <p className="truncate text-xs text-muted-foreground">
            {sablon ? `${sablon.klasor}${sablon.aciklama ? " — " + sablon.aciklama : ""}` : "Salt okunur: SELECT / WITH / PRAGMA (okuma). Ctrl+Enter çalıştırır; seçili metin varsa yalnız onu."}
          </p>
        </div>
        <Button onClick={() => void calistir()} disabled={calisiyor}>
          {calisiyor ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />} Çalıştır
        </Button>
        {sablon && <Button variant="outline" onClick={() => void guncelle()} disabled={!degisti || saltOkunur}><Save className="size-4" /> Kaydet</Button>}
        <Button variant="outline" onClick={() => setKayitAcik(sablon ? "kopya" : "yeni")} disabled={saltOkunur}>
          {sablon ? <><Copy className="size-4" /> Farklı kaydet</> : <><Save className="size-4" /> Şablon olarak kaydet</>}
        </Button>
        {sablon && (
          <Button variant="ghost" size="icon" title="Şablonu sil" onClick={() => setSilAcik(true)} disabled={saltOkunur}>
            <Trash2 className="size-4" />
          </Button>
        )}
      </div>

      <Textarea
        ref={alan}
        value={sql}
        onChange={(e) => setSql(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void calistir(); }
          else if (e.key === "Tab") {
            e.preventDefault();
            const t = e.currentTarget, b = t.selectionStart;
            setSql(sql.slice(0, b) + "  " + sql.slice(t.selectionEnd));
            requestAnimationFrame(() => t.setSelectionRange(b + 2, b + 2));
          }
        }}
        spellCheck={false}
        className="h-48 shrink-0 resize-y font-mono text-[13px] leading-relaxed"
      />

      {parametreler.length > 0 && (
        <div className="flex flex-wrap items-end gap-3">
          {parametreler.map((p) => (
            <div key={p} className="grid gap-1">
              <Label htmlFor={`p-${p}`} className="font-mono text-xs">:{p}</Label>
              <Input id={`p-${p}`} className="h-8 w-40" value={degerler[p] ?? ""}
                onChange={(e) => setDegerler((d) => ({ ...d, [p]: e.target.value }))}
                onKeyDown={(e) => { if (e.key === "Enter") void calistir(); }} />
            </div>
          ))}
          <span className="pb-1.5 text-xs text-muted-foreground">Sayıya benzeyen değerler sayı olarak gönderilir.</span>
        </div>
      )}

      {hata && <pre className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm whitespace-pre-wrap text-destructive">{hata}</pre>}
      {sonuc && (
        <>
          <p className="text-xs text-muted-foreground">
            {sonuc.satirlar.length.toLocaleString("tr-TR")} satır{sonuc.kesildi && ` (ilk ${sonuc.sinir.toLocaleString("tr-TR")}; sorguya LIMIT ekleyin)`} · {sonuc.sureMs} ms
          </p>
          <div className="flex min-h-48 flex-1 flex-col"><SonucTablosu sonuc={sonuc} /></div>
        </>
      )}

      <SablonDialog
        acik={kayitAcik !== null}
        kapat={() => setKayitAcik(null)}
        sql={sql}
        varsayilan={kayitAcik === "kopya" && sablon ? { klasor: sablon.klasor, ad: `${sablon.ad} (kopya)`, aciklama: sablon.aciklama ?? "" } : undefined}
        kaydedildi={async (id) => { await yenile(); sec({ tur: "sorgu", sablonId: id, anahtar: yeniAnahtar() }); }}
      />
      <Onay
        acik={silAcik}
        kapat={() => setSilAcik(false)}
        baslik="Şablon silinsin mi?"
        aciklama={`“${sablon?.ad}” şablonu silinecek. Silme denetim izine yazılır.`}
        onayla={async () => {
          try {
            await window.api["kayit:sil"]("sorgu_sablonu", sablon!.id);
            await yenile();
            sec({ tur: "sorgu", sql, anahtar: yeniAnahtar() });
            toast.success("Şablon silindi");
          } catch (e) {
            toast.error(hataMesaji(e));
          }
        }}
      />
    </div>
  );
}

function SablonDialog({ acik, kapat, sql, varsayilan, kaydedildi }: {
  acik: boolean;
  kapat: () => void;
  sql: string;
  varsayilan?: { klasor: string; ad: string; aciklama: string };
  kaydedildi: (id: number) => Promise<void>;
}) {
  const { sablonlar } = useDb();
  const [klasor, setKlasor] = useState("Genel");
  const [ad, setAd] = useState("");
  const [aciklama, setAciklama] = useState("");
  const klasorler = [...new Set(sablonlar.map((s: SorguSablonu) => s.klasor))];

  useEffect(() => {
    if (!acik) return;
    setKlasor(varsayilan?.klasor ?? "Genel");
    setAd(varsayilan?.ad ?? "");
    setAciklama(varsayilan?.aciklama ?? "");
  }, [acik]); // eslint-disable-line react-hooks/exhaustive-deps

  async function kaydet() {
    if (!ad.trim() || !klasor.trim()) { toast.error("Klasör ve ad gerekli"); return; }
    try {
      const id = await window.api["kayit:ekle"]("sorgu_sablonu", { klasor: klasor.trim(), ad: ad.trim(), aciklama: aciklama.trim() || null, sql });
      kapat();
      await kaydedildi(id);
      toast.success("Şablon kaydedildi");
    } catch (e) {
      const m = hataMesaji(e);
      toast.error(/UNIQUE/i.test(m) ? "Bu klasörde aynı adlı bir şablon var" : m);
    }
  }

  return (
    <Dialog open={acik} onOpenChange={(a) => !a && kapat()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Sorgu şablonu olarak kaydet</DialogTitle></DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="s-klasor">Klasör</Label>
            <Input id="s-klasor" list="s-klasorler" value={klasor} onChange={(e) => setKlasor(e.target.value)} />
            <datalist id="s-klasorler">{klasorler.map((k) => <option key={k} value={k} />)}</datalist>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="s-ad">Ad</Label>
            <Input id="s-ad" value={ad} onChange={(e) => setAd(e.target.value)} autoFocus onKeyDown={(e) => { if (e.key === "Enter") void kaydet(); }} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="s-aciklama">Açıklama</Label>
            <Input id="s-aciklama" value={aciklama} onChange={(e) => setAciklama(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button onClick={() => void kaydet()}>Kaydet</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

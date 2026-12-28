/**
 * Ofis Araçları > Takvim (yalnız sunucu/web sürümü): tek takvimin bütünü. Çalışma alanındaki Takvim sekmesiyle AYNI bileşen ve AYNI tablo;
 * burada üyesi olunan alanların etkinlikleri ile izin, ödeme vadesi, hukuki süre ve personel tarihleri (izinlere göre) de görünür.
 * "İzin çizelgesi": seçili ayda kimin hangi gün izinde olduğunu gösterir (izin.oku gerekir; firma erişimine göre süzülür).
 */
import { useEffect, useMemo, useState } from "react";
import { CalendarSync, ChevronLeft, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import type { CalismaTakvimOgesi, GoogleTakvimEsitleGirdi } from "../../../shared/api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hataMesaji } from "@/lib/bicim";
import { islemIzni } from "@/lib/alan-izin";
import { cn } from "@/lib/utils";
import { kullaniciIzinleri } from "../moduller";
import Takvim from "./calisma/Takvim";

const iki = (n: number) => String(n).padStart(2, "0");
const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const IZIN_RENK: Record<string, string> = { YILLIK: "bg-success/70", MAZERET: "bg-info/70", RAPOR: "bg-warning/70", "ÜCRETSİZ": "bg-muted-foreground/50", DEVAMSIZLIK: "bg-destructive/70" };

function IzinCizelgesi() {
  const [ay, setAy] = useState(() => { const d = new Date(); return { y: d.getFullYear(), a: d.getMonth() }; });
  const [liste, setListe] = useState<CalismaTakvimOgesi[]>([]);
  const gunSayisi = new Date(ay.y, ay.a + 1, 0).getDate();
  useEffect(() => {
    const bas = `${ay.y}-${iki(ay.a + 1)}-01`, son = `${ay.y}-${iki(ay.a + 1)}-${iki(gunSayisi)}`;
    window.api["takvim:ofis"]({ bas, son }).then((l) => setListe(l.filter((o) => o.kaynak === "izin")), (e) => toast.error(hataMesaji(e)));
  }, [ay, gunSayisi]);
  const satirlar = useMemo(() => {
    const m = new Map<string, CalismaTakvimOgesi[]>();
    for (const o of liste) { const kisi = o.baslik.split(" · ")[0]!; m.set(kisi, [...(m.get(kisi) ?? []), o]); }
    return [...m.entries()].sort((x, y) => x[0].localeCompare(y[0], "tr"));
  }, [liste]);
  const gunler = Array.from({ length: gunSayisi }, (_, i) => i + 1);
  const gunKodu = (g: number) => `${ay.y}-${iki(ay.a + 1)}-${iki(g)}`;
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Button size="icon" variant="outline" aria-label="Önceki ay" onClick={() => setAy((e) => (e.a === 0 ? { y: e.y - 1, a: 11 } : { y: e.y, a: e.a - 1 }))}><ChevronLeft /></Button>
        <div className="w-36 text-center text-sm font-medium">{AYLAR[ay.a]} {ay.y}</div>
        <Button size="icon" variant="outline" aria-label="Sonraki ay" onClick={() => setAy((e) => (e.a === 11 ? { y: e.y + 1, a: 0 } : { y: e.y, a: e.a + 1 }))}><ChevronRight /></Button>
        <div className="ml-4 flex gap-3 text-xs text-muted-foreground">{Object.entries(IZIN_RENK).map(([t, c]) => <span key={t} className="flex items-center gap-1"><span className={cn("size-2.5 rounded-sm", c)} />{t.toLocaleLowerCase("tr")}</span>)}</div>
      </div>
      <div className="overflow-auto rounded border bg-card">
        <table className="w-full border-collapse text-xs">
          <thead><tr><th className="sticky left-0 bg-card px-3 py-2 text-left font-medium">Personel</th>{gunler.map((g) => <th key={g} className="w-7 px-0 py-2 text-center font-normal text-muted-foreground">{g}</th>)}</tr></thead>
          <tbody>
            {satirlar.map(([kisi, izinler]) => (
              <tr key={kisi} className="border-t">
                <td className="sticky left-0 whitespace-nowrap bg-card px-3 py-1.5">{kisi}</td>
                {gunler.map((g) => {
                  const k = gunKodu(g);
                  const i = izinler.find((o) => o.baslangic <= k && (o.bitis ?? o.baslangic) >= k);
                  return <td key={g} className="p-0.5"><div className={cn("h-5 rounded-sm", i && (IZIN_RENK[i.durum ?? ""] ?? "bg-primary/60"))} title={i?.baslik} /></td>;
                })}
              </tr>
            ))}
            {!satirlar.length && <tr><td colSpan={gunSayisi + 1} className="px-3 py-8 text-center text-muted-foreground">Bu ay kayıtlı izin yok (ya da izin görme yetkiniz yok).</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const TAKVIM_KAYNAKLARI: Array<{ kod: NonNullable<GoogleTakvimEsitleGirdi["kaynaklar"]>[number]; ad: string }> = [
  { kod: "etkinlik", ad: "Ofis etkinlikleri" },
  { kod: "izin", ad: "İzinler" },
  { kod: "tatil", ad: "Resmî tatiller" },
  { kod: "odeme", ad: "Ödeme vadeleri" },
  { kod: "hukuk", ad: "Hukuki süreler" },
  { kod: "personel", ad: "Personel tarihleri" },
];

export default function OfisTakvimi() {
  const [gorunum, setGorunum] = useState<"takvim" | "cizelge">("takvim");
  const googleTakvimYazar = Boolean(kullaniciIzinleri()) && islemIzni("google.takvim");
  const [esitleAcik, setEsitleAcik] = useState(false);
  const [bas, setBas] = useState(() => { const d = new Date(); return `${d.getFullYear()}-${iki(d.getMonth() + 1)}-01`; });
  const [son, setSon] = useState(() => { const d = new Date(); const s = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); return `${d.getFullYear()}-${iki(d.getMonth() + 1)}-${iki(s)}`; });
  const [seciliKaynak, setSeciliKaynak] = useState<Set<string>>(() => new Set(TAKVIM_KAYNAKLARI.map((k) => k.kod)));
  const [esitleniyor, setEsitleniyor] = useState(false);

  const esitle = async () => {
    setEsitleniyor(true);
    try {
      const r = await window.api["google:takvimEsitle"]({
        bas,
        son,
        kaynaklar: [...seciliKaynak] as NonNullable<GoogleTakvimEsitleGirdi["kaynaklar"]>,
      });
      toast.success(`Google Takvim eşitlendi: ${r.eklenen} yeni, ${r.guncellenen} güncelleme, ${r.degismeyen} aynı`);
      setEsitleAcik(false);
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setEsitleniyor(false);
    }
  };

  return (
    <div className="space-y-3 p-4">
      <div className="flex items-center gap-2">
        <h1 className="mr-4 text-lg font-semibold">Takvim</h1>
        <Button size="sm" variant={gorunum === "takvim" ? "default" : "outline"} onClick={() => setGorunum("takvim")}>Takvim</Button>
        <Button size="sm" variant={gorunum === "cizelge" ? "default" : "outline"} onClick={() => setGorunum("cizelge")}>İzin çizelgesi</Button>
        {googleTakvimYazar && (
          <Button size="sm" variant="outline" className="ml-auto" onClick={() => setEsitleAcik(true)}>
            <CalendarSync /> Google Takvim'e Aktar
          </Button>
        )}
      </div>
      {gorunum === "takvim" ? <Takvim ofis /> : <IzinCizelgesi />}
      <Dialog open={esitleAcik} onOpenChange={setEsitleAcik}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Google Takvim'e Aktar</DialogTitle>
            <DialogDescription>Seçili tarih aralığındaki kayıtları kurumsal Google Takvim ile eşitler (kişisel çalışma alanı öğeleri aktarılmaz).</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Başlangıç</Label>
                <Input type="date" value={bas} onChange={(e) => setBas(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Bitiş</Label>
                <Input type="date" value={son} onChange={(e) => setSon(e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 rounded-md border p-2.5 text-xs">
              {TAKVIM_KAYNAKLARI.map((k) => (
                <label key={k.kod} className="flex cursor-pointer items-center gap-2">
                  <Checkbox
                    checked={seciliKaynak.has(k.kod)}
                    onCheckedChange={(ok) => setSeciliKaynak((eski) => {
                      const yeni = new Set(eski);
                      if (ok) yeni.add(k.kod); else yeni.delete(k.kod);
                      return yeni;
                    })}
                  />
                  <span>{k.ad}</span>
                </label>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEsitleAcik(false)}>Vazgeç</Button>
            <Button disabled={esitleniyor || !seciliKaynak.size || son < bas} onClick={() => void esitle()}>
              <CalendarSync /> {esitleniyor ? "Eşitleniyor…" : "Eşitle"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

import { useEffect, useState } from "react";
import { FileText, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import type { EvrakKaydi, SablonBilgisi, StudyoBelge } from "@bordro/db/tipler";
import type { Firma, Personel } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { hataMesaji } from "@/lib/bicim";
import { islemIzni } from "../../lib/alan-izin";

export interface EvrakKayitDialogProps {
  acik: boolean;
  kapat: () => void;
  firmalar: Firma[];
  belgeler: StudyoBelge[];
  sablonlar: SablonBilgisi[];
  varsayilanFirmaId?: number | null;
  varsayilanBelge?: StudyoBelge | null;
  varsayilanSablonId?: number | null;
  varsayilanBaslik?: string;
  onKaydedildi: (evrakNo: string) => Promise<void> | void;
}

export function EvrakKayitDialog(p: EvrakKayitDialogProps) {
  const yazar = islemIzni("personel.yaz");
  const [firmaId, setFirmaId] = useState<number | null>(p.varsayilanFirmaId ?? null);
  const [belgeId, setBelgeId] = useState<number | null>(p.varsayilanBelge?.id ?? null);
  const [sablonId, setSablonId] = useState<number | null>(p.varsayilanSablonId ?? p.varsayilanBelge?.sablonId ?? null);
  const [personelId, setPersonelId] = useState<number | null>(null);
  const [baslik, setBaslik] = useState(p.varsayilanBaslik ?? p.varsayilanBelge?.ad ?? "");
  const [muhatap, setMuhatap] = useState("");
  const [birim, setBirim] = useState("");
  const [aciklama, setAciklama] = useState("");
  const [personeller, setPersoneller] = useState<Personel[]>([]);
  const [kaydediliyor, setKaydediliyor] = useState(false);

  useEffect(() => {
    if (!p.acik) return;
    setFirmaId(p.varsayilanBelge?.firmaId ?? p.varsayilanFirmaId ?? null);
    setBelgeId(p.varsayilanBelge?.id ?? null);
    setSablonId(p.varsayilanSablonId ?? p.varsayilanBelge?.sablonId ?? null);
    setPersonelId(null);
    setBaslik(p.varsayilanBaslik ?? p.varsayilanBelge?.ad ?? "");
    setMuhatap("");
    setBirim("");
    setAciklama("");
  }, [p.acik, p.varsayilanBelge, p.varsayilanFirmaId, p.varsayilanSablonId, p.varsayilanBaslik]);

  useEffect(() => {
    if (!p.acik) return;
    const filtre = firmaId ? { firma_id: firmaId } : undefined;
    void window.api["kayit:liste"]("personel", filtre, ["soyad", "ad"])
      .then((l) => setPersoneller(l.slice(0, 300)))
      .catch((e) => { setPersoneller([]); toast.error(hataMesaji(e)); });
  }, [p.acik, firmaId]);

  if (!p.acik) return null;

  const kaydet = async () => {
    if (!yazar) { toast.error("Resmî evrak sayısı verme yetkiniz yok."); return; }
    if (!baslik.trim()) { toast.error("Evrak başlığı / konusu yazın."); return; }
    setKaydediliyor(true);
    try {
      const r = await window.api["studyo:evrakKaydet"]({
        firmaId,
        belgeId,
        sablonId,
        personelId,
        baslik: baslik.trim(),
        muhatap: muhatap.trim(),
        birim: birim.trim(),
        aciklama: aciklama.trim() || null,
      });
      toast.success(`Resmî evrak sayısı verildi: ${r.evrakNo}`);
      await p.onKaydedildi(r.evrakNo);
      p.kapat();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setKaydediliyor(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={p.kapat}>
      <div className="max-h-[90vh] w-full max-w-lg space-y-3 overflow-y-auto rounded-xl border bg-card p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-base font-semibold">Yeni Resmî Evrak Kaydı (Firma Bazlı Sayaç)</h3>
        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div className="space-y-1">
            <Label>Firma Sayacı</Label>
            <select className="h-8 w-full rounded-md border bg-secondary px-2 text-xs" value={firmaId ?? ""} onChange={(e) => setFirmaId(e.target.value ? Number(e.target.value) : null)}>
              <option value="">GRUP — Ortak Sayaç</option>
              {p.firmalar.map((f) => <option key={f.id} value={f.id}>{f.kod} — {f.unvan}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label>Envanter Belgesi</Label>
            <select
              className="h-8 w-full rounded-md border bg-secondary px-2 text-xs"
              value={belgeId ?? ""}
              onChange={(e) => {
                const b = p.belgeler.find((x) => x.id === Number(e.target.value)) ?? null;
                setBelgeId(b?.id ?? null);
                if (b) {
                  if (!baslik.trim()) setBaslik(b.ad);
                  if (b.sablonId) setSablonId(b.sablonId);
                }
              }}
            >
              <option value="">— Seçilmedi —</option>
              {p.belgeler.map((b) => <option key={b.id} value={b.id}>{b.kod} · {b.ad}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label>Bağlı Şablon (isteğe bağlı)</Label>
            <select className="h-8 w-full rounded-md border bg-secondary px-2 text-xs" value={sablonId ?? ""} onChange={(e) => setSablonId(e.target.value ? Number(e.target.value) : null)}>
              <option value="">— Seçilmedi —</option>
              {p.sablonlar.map((s) => <option key={s.id} value={s.id}>{s.tur_kodu ?? "FRM"} · {s.ad}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label>İlgili Personel (isteğe bağlı)</Label>
            <select className="h-8 w-full rounded-md border bg-secondary px-2 text-xs" value={personelId ?? ""} onChange={(e) => setPersonelId(e.target.value ? Number(e.target.value) : null)}>
              <option value="">— Personel bağı yok —</option>
              {personeller.map((per) => <option key={per.id} value={per.id}>{per.ad} {per.soyad}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label>Muhatap / Kurum</Label>
            <Input className="h-8 text-xs" placeholder="SGK / İŞKUR / İcra Md. / İç Yazışma" value={muhatap} onChange={(e) => setMuhatap(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Birim / Dosya No</Label>
            <Input className="h-8 text-xs" placeholder="Örn: 2026/1420 E." value={birim} onChange={(e) => setBirim(e.target.value)} />
          </div>
        </div>
        <div className="space-y-1 text-xs">
          <Label>Konu / Başlık</Label>
          <Input className="h-8 text-xs" value={baslik} onChange={(e) => setBaslik(e.target.value)} placeholder="Evrak konusunu yazın..." />
        </div>
        <div className="space-y-1 text-xs">
          <Label>Açıklama (isteğe bağlı)</Label>
          <Textarea rows={2} className="text-xs" value={aciklama} onChange={(e) => setAciklama(e.target.value)} />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button size="sm" variant="outline" onClick={p.kapat}>Vazgeç</Button>
          <Button size="sm" disabled={kaydediliyor} onClick={() => void kaydet()}>
            {kaydediliyor ? "Kaydediliyor..." : "Sayı Ver ve Kaydet"}
          </Button>
        </div>
      </div>
    </div>
  );
}

export interface KayitDefteriSekmesiProps {
  kayitlar: EvrakKaydi[];
  sonrakiOnizleme: string;
  firmalar: Firma[];
  belgeler: StudyoBelge[];
  sablonlar: SablonBilgisi[];
  onFiltreDegis: (f: { firmaId: number | null; yil: number | null; arama: string }) => void;
  onYeniEvrakAc: () => void;
  onEvrakA4Ac: (e: EvrakKaydi) => void;
}

export function KayitDefteriSekmesi(p: KayitDefteriSekmesiProps) {
  const yazar = islemIzni("personel.yaz");
  const buYil = new Date().getFullYear();
  const [firmaId, setFirmaId] = useState<string>("");
  const [yil, setYil] = useState<string>(String(buYil));
  const [arama, setArama] = useState("");

  useEffect(() => {
    const t = setTimeout(() => {
      p.onFiltreDegis({
        firmaId: firmaId ? Number(firmaId) : null,
        yil: yil ? Number(yil) : null,
        arama,
      });
    }, 150);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firmaId, yil, arama]);

  return (
    <div className="flex h-full min-h-0 w-full max-w-full min-w-0 flex-col overflow-hidden bg-background p-3">
      <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-bold tracking-tight">Resmî Evrak Kayıt Defteri</h1>
          <p className="text-xs text-muted-foreground">
            Firma bazlı sıradaki numara: <span className="font-mono font-semibold text-primary">{p.sonrakiOnizleme}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative w-52">
            <Search className="absolute left-2.5 top-2 size-3.5 text-muted-foreground" />
            <Input className="h-8 pl-8 text-xs" placeholder="Evrak no, kod, konu..." value={arama} onChange={(e) => setArama(e.target.value)} />
          </div>
          <select className="h-8 rounded-md border bg-card px-2 text-xs" value={firmaId} onChange={(e) => setFirmaId(e.target.value)}>
            <option value="">Tüm Firmalar (Grup)</option>
            {p.firmalar.map((f) => <option key={f.id} value={f.id}>{f.kod}</option>)}
          </select>
          <select className="h-8 rounded-md border bg-card px-2 text-xs" value={yil} onChange={(e) => setYil(e.target.value)}>
            <option value="">Tüm Yıllar</option>
            {[buYil, buYil - 1, buYil - 2].map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          {yazar && (
            <Button size="sm" className="h-8 text-xs" onClick={p.onYeniEvrakAc}>
              <Plus className="size-3.5" /> Yeni Resmî Evrak
            </Button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto rounded-lg border bg-card">
        <table className="w-full min-w-[780px] border-collapse text-xs">
          <thead className="sticky top-0 bg-secondary text-left text-[11px] uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2">Evrak No</th>
              <th className="px-3 py-2">Belge Kodu</th>
              <th className="px-3 py-2">Başlık / Konu</th>
              <th className="px-3 py-2">Muhatap / Birim</th>
              <th className="px-3 py-2">Firma</th>
              <th className="px-3 py-2">Personel</th>
              <th className="px-3 py-2">Tarih</th>
              <th className="px-3 py-2">Oluşturan</th>
              <th className="px-3 py-2 text-right">İşlem</th>
            </tr>
          </thead>
          <tbody>
            {p.kayitlar.map((k) => (
              <tr key={k.id} className="border-t hover:bg-secondary/40">
                <td className="px-3 py-2 font-mono font-bold text-primary">{k.evrakNo}</td>
                <td className="px-3 py-2 font-mono">{k.belgeKodu || "—"}</td>
                <td className="px-3 py-2 font-medium">{k.baslik}</td>
                <td className="px-3 py-2">
                  <div>{k.muhatap || "—"}</div>
                  {k.birim && <div className="text-[10px] text-muted-foreground">{k.birim}</div>}
                </td>
                <td className="px-3 py-2">{k.firmaKod ?? "GRUP"}</td>
                <td className="px-3 py-2">{k.personelAd ?? "—"}</td>
                <td className="px-3 py-2">{new Date(k.olusturma).toLocaleDateString("tr-TR")}</td>
                <td className="px-3 py-2 text-muted-foreground">{k.olusturan}</td>
                <td className="px-3 py-2 text-right">
                  <Button size="sm" variant="outline" className="h-6 px-2 text-[11px]" onClick={() => p.onEvrakA4Ac(k)}>
                    <FileText className="size-3" /> A4 Aç
                  </Button>
                </td>
              </tr>
            ))}
            {!p.kayitlar.length && (
              <tr>
                <td colSpan={9} className="px-4 py-12 text-center text-muted-foreground">
                  Henüz resmî evrak kaydı yok. Yeni evrak oluşturabilir veya Pro A4 Editör&apos;den belge üretirken evrak sayısı verebilirsiniz.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

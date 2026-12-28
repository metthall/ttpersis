/** Form: düzenleyen soruları kurar; üyeler (görüntüleyici dahil) cevaplar, kişi başına tek cevap (yeniden gönderince güncellenir). Sonuçları yalnız düzenleyen görür. */
import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { CalismaAlaniIci, CalismaFormSorusu, CalismaIcerik } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { hataMesaji } from "@/lib/bicim";

type Form = CalismaIcerik["formlar"][number];
type Cevap = Record<string, string | number | boolean>;
const TURLER: Record<CalismaFormSorusu["tur"], string> = { METIN: "Kısa metin", UZUN: "Uzun metin", SAYI: "Sayı", SECIM: "Seçim", EVET_HAYIR: "Evet / Hayır" };
const hata = (e: unknown) => toast.error(hataMesaji(e));
const yeniSoru = (n: number): CalismaFormSorusu => ({ id: `s${n}`, etiket: "", tur: "METIN", zorunlu: false });

export default function Formlar({ ic, yenile }: { ic: CalismaAlaniIci; yenile: () => void }) {
  const [liste, setListe] = useState<Form[]>([]);
  const [secili, setSecili] = useState<Form | null>(null);
  const [kur, setKur] = useState<{ id?: number; baslik: string; aciklama: string; acik: boolean; gorevOlustur: boolean; sorular: CalismaFormSorusu[] } | null>(null);
  const [cevap, setCevap] = useState<Cevap>({});
  const [sonuc, setSonuc] = useState<Array<{ kisi: string; cevaplar: Cevap }> | null>(null);

  const yukle = useCallback(() => window.api["alan:icerik"]({ alanId: ic.alan.id }).then((r) => {
    setListe(r.formlar);
    setSecili((s) => (s ? (r.formlar.find((f) => f.id === s.id) ?? null) : null));
  }, hata), [ic.alan.id]);
  useEffect(() => { setSecili(null); setKur(null); void yukle(); }, [yukle]);
  useEffect(() => { setCevap(secili?.benimCevabim ?? {}); setSonuc(null); }, [secili?.id, secili?.benimCevabim]);

  const kaydetForm = () => {
    if (!kur || !kur.baslik.trim() || kur.sorular.length === 0) return toast.error("Başlık ve en az bir soru gerekli");
    window.api["alan:formKaydet"]({ ...kur, alanId: ic.alan.id, sorular: kur.sorular.map((s) => ({ ...s, secenekler: s.tur === "SECIM" ? s.secenekler : undefined })) })
      .then(() => { setKur(null); void yukle(); }, hata);
  };
  const gonder = () => secili && window.api["alan:formCevapla"]({ alanId: ic.alan.id, formId: secili.id, cevaplar: cevap }).then((r) => { toast.success(r.gorevAcildi ? "Talebin alındı, alanda görev olarak açıldı" : "Cevabın kaydedildi"); if (r.gorevAcildi) yenile(); void yukle(); }, hata);
  const sonuclar = () => secili && window.api["alan:formSonuc"]({ alanId: ic.alan.id, formId: secili.id }).then(setSonuc, hata);
  const sorSatiri = (s: CalismaFormSorusu) => {
    const v = cevap[s.id];
    const set = (x: string | number | boolean) => setCevap({ ...cevap, [s.id]: x });
    return (
      <label key={s.id} className="block space-y-1">
        <span className="text-xs text-muted-foreground">{s.etiket}{s.zorunlu && " *"}</span>
        {s.tur === "UZUN" ? <Textarea rows={3} value={String(v ?? "")} onChange={(e) => set(e.target.value)} />
          : s.tur === "SECIM" ? <select className="block rounded border bg-background px-2 py-1" value={String(v ?? "")} onChange={(e) => set(e.target.value)}><option value="">Seçin…</option>{s.secenekler?.map((o) => <option key={o} value={o}>{o}</option>)}</select>
          : s.tur === "EVET_HAYIR" ? <select className="block rounded border bg-background px-2 py-1" value={v === undefined ? "" : v ? "e" : "h"} onChange={(e) => set(e.target.value === "e")}><option value="">Seçin…</option><option value="e">Evet</option><option value="h">Hayır</option></select>
          : <Input type={s.tur === "SAYI" ? "number" : "text"} value={String(v ?? "")} onChange={(e) => set(s.tur === "SAYI" ? e.target.value : e.target.value)} />}
      </label>
    );
  };

  return (
    <div className="flex max-w-4xl gap-4 text-sm">
      <div className="w-64 shrink-0 space-y-1">
        {ic.duzenle && <Button size="sm" variant="outline" onClick={() => { setSecili(null); setKur({ baslik: "", aciklama: "", acik: true, gorevOlustur: false, sorular: [yeniSoru(1)] }); }}><Plus className="size-3" /> Yeni form</Button>}
        {liste.map((f) => (
          <button key={f.id} onClick={() => { setKur(null); setSecili(f); }} className="w-full rounded border px-2 py-1.5 text-left hover:bg-accent">
            <div>{f.baslik}</div>
            <div className="text-xs text-muted-foreground">{f.acik ? "Açık" : "Kapalı"}{f.gorevOlustur ? " · talep" : ""}{f.cevapSayisi !== null ? ` · ${f.cevapSayisi} cevap` : ""}{f.benimCevabim ? " · cevapladın" : ""}</div>
          </button>
        ))}
        {liste.length === 0 && <p className="text-muted-foreground">Henüz form yok.</p>}
      </div>

      {kur && (
        <div className="min-w-0 flex-1 space-y-2">
          <Input value={kur.baslik} onChange={(e) => setKur({ ...kur, baslik: e.target.value })} placeholder="Form başlığı" />
          <Textarea rows={2} value={kur.aciklama} onChange={(e) => setKur({ ...kur, aciklama: e.target.value })} placeholder="Açıklama" />
          {kur.sorular.map((s, i) => (
            <div key={s.id} className="space-y-1 rounded border p-2">
              <div className="flex gap-2">
                <Input value={s.etiket} onChange={(e) => setKur({ ...kur, sorular: kur.sorular.map((x, j) => (j === i ? { ...x, etiket: e.target.value } : x)) })} placeholder="Soru" />
                <select aria-label="Soru türü" className="rounded border bg-background px-1" value={s.tur} onChange={(e) => setKur({ ...kur, sorular: kur.sorular.map((x, j) => (j === i ? { ...x, tur: e.target.value as CalismaFormSorusu["tur"] } : x)) })}>
                  {Object.entries(TURLER).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={s.zorunlu} onChange={(e) => setKur({ ...kur, sorular: kur.sorular.map((x, j) => (j === i ? { ...x, zorunlu: e.target.checked } : x)) })} />Zorunlu</label>
                <Button size="sm" variant="ghost" onClick={() => setKur({ ...kur, sorular: kur.sorular.filter((_, j) => j !== i) })}><Trash2 className="size-3" /></Button>
              </div>
              {s.tur === "SECIM" && <Input value={(s.secenekler ?? []).join(", ")} placeholder="Seçenekler, virgülle ayırın"
                onChange={(e) => setKur({ ...kur, sorular: kur.sorular.map((x, j) => (j === i ? { ...x, secenekler: e.target.value.split(",").map((t) => t.trim()).filter(Boolean) } : x)) })} />}
            </div>
          ))}
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setKur({ ...kur, sorular: [...kur.sorular, yeniSoru(Math.max(0, ...kur.sorular.map((s) => Number(s.id.slice(1)) || 0)) + 1)] })}>Soru ekle</Button>
            <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={kur.acik} onChange={(e) => setKur({ ...kur, acik: e.target.checked })} />Cevaba açık</label>
            <label className="flex items-center gap-1 text-xs" title="Her gönderim alanda bir görev açar"><input type="checkbox" checked={kur.gorevOlustur} onChange={(e) => setKur({ ...kur, gorevOlustur: e.target.checked })} />Talep formu: gönderim göreve dönüşsün</label>
            <Button size="sm" onClick={kaydetForm}>Kaydet</Button>
            <Button size="sm" variant="ghost" onClick={() => setKur(null)}>Vazgeç</Button>
          </div>
        </div>
      )}

      {secili && !kur && (
        <div className="min-w-0 flex-1 space-y-2">
          <h3 className="font-medium">{secili.baslik}</h3>
          {secili.aciklama && <p className="text-muted-foreground">{secili.aciklama}</p>}
          {secili.acik ? <>{secili.sorular.map(sorSatiri)}<Button size="sm" onClick={gonder}>{secili.benimCevabim ? "Cevabı güncelle" : "Gönder"}</Button></> : <p className="text-muted-foreground">Bu form cevaba kapalı.</p>}
          {ic.duzenle && (
            <div className="flex gap-2 border-t pt-2">
              <Button size="sm" variant="outline" onClick={() => setKur({ id: secili.id, baslik: secili.baslik, aciklama: secili.aciklama, acik: secili.acik, gorevOlustur: secili.gorevOlustur, sorular: secili.sorular })}>Formu düzenle</Button>
              <Button size="sm" variant="outline" onClick={sonuclar}>Cevapları gör</Button>
              <Button size="sm" variant="ghost" onClick={() => { if (window.confirm("Form ve tüm cevapları silinsin mi?")) window.api["alan:formSil"]({ alanId: ic.alan.id, id: secili.id }).then(() => { setSecili(null); void yukle(); }, hata); }}><Trash2 className="size-3" /></Button>
            </div>
          )}
          {sonuc && (
            <table className="w-full border text-xs"><thead><tr><th className="border p-1 text-left">Kişi</th>{secili.sorular.map((s) => <th key={s.id} className="border p-1 text-left">{s.etiket}</th>)}</tr></thead>
              <tbody>{sonuc.map((r) => <tr key={r.kisi}><td className="border p-1">{r.kisi}</td>{secili.sorular.map((s) => <td key={s.id} className="border p-1">{typeof r.cevaplar[s.id] === "boolean" ? (r.cevaplar[s.id] ? "Evet" : "Hayır") : String(r.cevaplar[s.id] ?? "")}</td>)}</tr>)}
                {sonuc.length === 0 && <tr><td className="p-1 text-muted-foreground" colSpan={secili.sorular.length + 1}>Henüz cevap yok.</td></tr>}</tbody></table>
          )}
        </div>
      )}
    </div>
  );
}

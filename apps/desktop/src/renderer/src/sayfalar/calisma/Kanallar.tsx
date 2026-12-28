/**
 * Kanallar (Slack tarzı), yalnız ekip alanında. Kanalı yalnız yönetici açar; özel kanalı yalnız listelenen üyeler görür.
 * İlk sürümde anlık iletim yok: açık kanal 4 sn'de bir yeni mesajı yoklar, liste okunmamış rozetiyle yenilenir.
 * Sohbette TC, IBAN ve gerçek ücret paylaşılmaz (kullanım kuralı).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Archive, Hash, Lock, Plus } from "lucide-react";
import { toast } from "sonner";
import type { CalismaAlaniIci, CalismaKanal, CalismaMesaj } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { islemIzni } from "../../lib/alan-izin";

const hata = (e: unknown) => toast.error(hataMesaji(e));
const saat = (s: string) => new Date(s).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const YOKLAMA_MS = 4000;

export default function Kanallar({ ic }: { ic: CalismaAlaniIci }) {
  const yonetici = islemIzni("calisma.ekipYonet");
  const [kanallar, setKanallar] = useState<CalismaKanal[]>([]);
  const [secili, setSecili] = useState<number | null>(null);
  const [mesajlar, setMesajlar] = useState<CalismaMesaj[]>([]);
  const [metin, setMetin] = useState("");
  const [yeni, setYeni] = useState<{ ad: string; aciklama: string; ozel: boolean; uyeler: number[] } | null>(null);
  const akis = useRef<HTMLDivElement>(null);
  const son = useRef(0);

  const listeYukle = useCallback(() => window.api["alan:kanalListe"]({ alanId: ic.alan.id }).then((l) => {
    setKanallar(l);
    setSecili((s) => (s !== null && l.some((c) => c.id === s) ? s : (l.find((c) => !c.arsivde)?.id ?? l[0]?.id ?? null)));
  }, hata), [ic.alan.id]);
  useEffect(() => { void listeYukle(); }, [listeYukle]);

  // Kanal değişince baştan yükle; sonra yoklayarak yenileri ekle.
  useEffect(() => {
    setMesajlar([]); son.current = 0;
    if (secili === null) return;
    let iptal = false;
    const ilk = () => window.api["alan:mesajListe"]({ kanalId: secili }).then((r) => { if (iptal) return; setMesajlar(r.mesajlar); son.current = r.mesajlar.at(-1)?.id ?? 0; }, hata);
    const yokla = () => window.api["alan:mesajListe"]({ kanalId: secili, sonra: son.current }).then((r) => {
      if (iptal) return;
      if (r.mesajlar.length) { setMesajlar((m) => [...m, ...r.mesajlar]); son.current = r.mesajlar.at(-1)!.id; }
      void listeYukle();
    }, () => undefined);
    void ilk();
    const t = setInterval(() => { if (!document.hidden) void yokla(); }, YOKLAMA_MS);
    return () => { iptal = true; clearInterval(t); };
  }, [secili, listeYukle]);
  useEffect(() => { akis.current?.scrollTo({ top: akis.current.scrollHeight }); }, [mesajlar.length]);

  const kanal = kanallar.find((c) => c.id === secili) ?? null;
  const yazabilir = ic.duzenle && kanal !== null && !kanal.arsivde;
  const gonder = () => {
    if (!kanal || !metin.trim()) return;
    window.api["alan:mesajGonder"]({ kanalId: kanal.id, metin: metin.trim() }).then(async () => {
      setMetin("");
      const r = await window.api["alan:mesajListe"]({ kanalId: kanal.id, sonra: son.current });
      if (r.mesajlar.length) { setMesajlar((m) => [...m, ...r.mesajlar]); son.current = r.mesajlar.at(-1)!.id; }
    }, hata);
  };
  const kaydetKanal = () => {
    if (!yeni) return;
    window.api["alan:kanalKaydet"]({ alanId: ic.alan.id, ad: yeni.ad, aciklama: yeni.aciklama || null, ozel: yeni.ozel, uyeler: yeni.uyeler })
      .then((r) => { setYeni(null); void listeYukle().then(() => setSecili(r.id)); }, hata);
  };
  const arsivle = () => kanal && window.api["alan:kanalKaydet"]({ id: kanal.id, alanId: ic.alan.id, ad: kanal.ad, aciklama: kanal.aciklama, ozel: kanal.ozel, uyeler: kanal.uyeler ?? [], arsivde: !kanal.arsivde }).then(listeYukle, hata);

  return (
    <div className="flex h-[calc(100vh-14rem)] min-h-96 max-w-5xl overflow-hidden rounded border text-sm">
      <div className="flex w-56 shrink-0 flex-col gap-1 overflow-y-auto border-r bg-accent/20 p-2">
        <div className="flex items-center justify-between px-1 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
          <span>Kanallar</span>
          {yonetici && <button aria-label="Kanal aç" onClick={() => setYeni({ ad: "", aciklama: "", ozel: false, uyeler: [] })}><Plus className="size-3" /></button>}
        </div>
        {kanallar.map((c) => (
          <button key={c.id} onClick={() => { setYeni(null); setSecili(c.id); }}
            className={cn("flex items-center justify-between rounded px-2 py-1.5 text-left hover:bg-accent", secili === c.id && "bg-accent font-medium", c.arsivde && "text-muted-foreground")}>
            <span className="flex items-center gap-1 truncate">{c.ozel ? <Lock className="size-3" /> : <Hash className="size-3" />}{c.ad}</span>
            {c.okunmamis > 0 && <span className="ml-1 rounded-full bg-primary px-1.5 text-xs text-primary-foreground">{c.okunmamis}</span>}
          </button>
        ))}
        {kanallar.length === 0 && <p className="px-2 text-muted-foreground">Görebileceğin kanal yok.</p>}
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        {yeni ? (
          <div className="space-y-2 p-4">
            <h3 className="font-medium">Yeni kanal</h3>
            <Input value={yeni.ad} onChange={(e) => setYeni({ ...yeni, ad: e.target.value })} placeholder="kanal-adi (küçük harf, boşluksuz)" />
            <Input value={yeni.aciklama} onChange={(e) => setYeni({ ...yeni, aciklama: e.target.value })} placeholder="Açıklama (isteğe bağlı)" />
            <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={yeni.ozel} onChange={(e) => setYeni({ ...yeni, ozel: e.target.checked })} />Özel kanal: yalnız seçilen üyeler görür (yönetici dahil)</label>
            {yeni.ozel && (
              <div className="max-h-40 space-y-1 overflow-y-auto rounded border p-2">
                {ic.uyeler.map((u) => (
                  <label key={u.kullaniciId} className="flex items-center gap-1 text-xs"><input type="checkbox" checked={yeni.uyeler.includes(u.kullaniciId)}
                    onChange={(e) => setYeni({ ...yeni, uyeler: e.target.checked ? [...yeni.uyeler, u.kullaniciId] : yeni.uyeler.filter((x) => x !== u.kullaniciId) })} />{u.adSoyad}</label>
                ))}
              </div>
            )}
            <div className="flex gap-2"><Button size="sm" onClick={kaydetKanal}>Aç</Button><Button size="sm" variant="ghost" onClick={() => setYeni(null)}>Vazgeç</Button></div>
          </div>
        ) : !kanal ? <p className="p-4 text-muted-foreground">Soldan bir kanal seç.</p> : (
          <>
            <div className="flex items-center justify-between border-b px-4 py-2">
              <div><span className="font-medium">#{kanal.ad}</span>{kanal.arsivde && <span className="ml-2 text-xs text-muted-foreground">arşivde</span>}
                {kanal.aciklama && <span className="ml-3 text-xs text-muted-foreground">{kanal.aciklama}</span>}</div>
              {yonetici && <Button size="sm" variant="ghost" onClick={arsivle}><Archive className="size-3" /> {kanal.arsivde ? "Arşivden çıkar" : "Arşivle"}</Button>}
            </div>
            <div ref={akis} className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
              {mesajlar.map((m) => (
                <div key={m.id}><div className="text-xs text-muted-foreground"><span className="font-medium text-foreground">{m.gonderen}</span> · {saat(m.olusturma)}</div><div className="whitespace-pre-wrap">{m.metin}</div></div>
              ))}
              {mesajlar.length === 0 && <p className="text-muted-foreground">Henüz mesaj yok.</p>}
            </div>
            <div className="border-t p-3">
              {yazabilir ? (
                <div className="flex gap-2">
                  <Input value={metin} onChange={(e) => setMetin(e.target.value)} placeholder={`#${kanal.ad} kanalına yaz`} onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && gonder()} />
                  <Button onClick={gonder}>Gönder</Button>
                </div>
              ) : <p className="text-xs text-muted-foreground">{kanal.arsivde ? "Arşivdeki kanala yazılamaz." : "Bu alanda yalnız okuma yetkin var."}</p>}
              <p className="mt-1 text-xs text-muted-foreground">Sohbette TC, IBAN ve gerçek ücret paylaşma.</p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

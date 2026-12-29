/** Asistan: sağda açılan sohbet paneli. Yalnız sunucu sürümünde, `ai.kullan` izniyle (sunucudaki karşılığı rotalar/ai.ts). */
import { useCallback, useEffect, useRef, useState } from "react";
import { History, Loader2, Maximize2, Minimize2, Plus, SendHorizontal, Sparkles, Square, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { useCalisma } from "../../calisma";
import { modulGorunur } from "../../moduller";
import { akisIstegi, istek } from "../../web/api-istemci";
import { BicimliMetin } from "./BicimliMetin";

interface Kaynak { etiket: string; sayfa: string | null }
interface Ileti { rol: "user" | "assistant"; metin: string; araclar: Kaynak[]; altGorevler?: string[]; hata?: string }
interface Durum { hazir: boolean; ajan: boolean; yalnizAjan: boolean; uyelikle: boolean; model: string | null; komutlar: Array<{ komut: string; baslik: string; aciklama: string }> }
interface SohbetOzeti { id: number; baslik: string; son: string }

const tekil = (l: Kaynak[]): Kaynak[] => [...new Map(l.map((k) => [k.etiket, k])).values()];
const zaman = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Art arda gelen asistan adımlarını (araç, araç, yanıt) tek balonda toplar. */
function birlestir(l: Ileti[]): Ileti[] {
  const s: Ileti[] = [];
  for (const m of l) {
    const o = s.at(-1);
    if (m.rol === "assistant" && o?.rol === "assistant") { o.metin = [o.metin, m.metin].filter(Boolean).join("\n\n"); o.araclar = [...o.araclar, ...m.araclar]; }
    else s.push({ ...m });
  }
  return s;
}

export default function AsistanPaneli({ acik, kapat, aktif, git }: { acik: boolean; kapat: () => void; aktif: string; git: (modulId: string) => void }) {
  const { firma } = useCalisma();
  const [durum, setDurum] = useState<Durum | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [sohbetId, setSohbetId] = useState<number | null>(null);
  const [iletiler, setIletiler] = useState<Ileti[]>([]);
  const [gecmis, setGecmis] = useState<SohbetOzeti[] | null>(null);
  const [metin, setMetin] = useState("");
  const [suruyor, setSuruyor] = useState(false);
  const [uzunIs, setUzunIs] = useState(false);
  const [genis, setGenis] = useState(false);
  const iptal = useRef<AbortController | null>(null);
  const kaydirma = useRef<HTMLDivElement>(null), yazi = useRef<HTMLTextAreaElement>(null), altta = useRef(true);

  useEffect(() => { istek<Durum>("GET", "/api/ai/durum").then(setDurum, (e) => setHata(hataMesaji(e))); return () => iptal.current?.abort(); }, []);
  useEffect(() => { if (acik) yazi.current?.focus(); }, [acik, durum]);
  // Kullanıcı yukarı kaydırdıysa yanıt gelirken yerinden oynatılmaz.
  useEffect(() => { const k = kaydirma.current; if (k && altta.current) k.scrollTop = k.scrollHeight; }, [iletiler, acik]);

  const sonIleti = useCallback((f: (m: Ileti) => Ileti) => setIletiler((l) => [...l.slice(0, -1), f(l.at(-1)!)]), []);

  const gonder = async (ham: string) => {
    const soru = ham.trim();
    if (!soru || suruyor || !durum?.hazir) return;
    const kontrol = new AbortController();
    iptal.current = kontrol; altta.current = true;
    setMetin(""); setGecmis(null); setSuruyor(true);
    setIletiler((l) => [...l, { rol: "user", metin: soru, araclar: [] }, { rol: "assistant", metin: "", araclar: [] }]);
    let bitti = false, aracSonrasi = false;
    try {
      await akisIstegi("/api/ai/sohbet", { sohbetId, metin: soru, bicim: uzunIs ? "ajan" : "hizli", sayfa: aktif, firmaId: firma?.id ?? null }, (o) => {
        if (o.t === "sohbet") setSohbetId(o.id as number);
        else if (o.t === "metin") { const ek = aracSonrasi ? "\n\n" : ""; aracSonrasi = false; sonIleti((m) => ({ ...m, metin: m.metin + (m.metin ? ek : "") + String(o.p) })); }
        else if (o.t === "arac") { aracSonrasi = true; sonIleti((m) => ({ ...m, araclar: [...m.araclar, { etiket: String(o.etiket), sayfa: o.sayfa as string | null }] })); }
        else if (o.t === "altGorev") { aracSonrasi = true; sonIleti((m) => ({ ...m, altGorevler: [...(m.altGorevler ?? []), String(o.ad)] })); }
        else if (o.t === "bitti") { bitti = true; if (o.durma === "ret") sonIleti((m) => ({ ...m, metin: "", hata: String(o.mesaj) })); else if (o.durma === "sinir") sonIleti((m) => ({ ...m, hata: "Yanıt uzunluk sınırına takıldı. \"Devam et\" yazabilirsiniz." })); }
        else if (o.t === "hata") { bitti = true; sonIleti((m) => ({ ...m, hata: String(o.mesaj) })); }
      }, kontrol.signal);
      if (!bitti) sonIleti((m) => ({ ...m, hata: "Bağlantı koptu; yanıt yarım kaldı." }));
    } catch (e) {
      sonIleti((m) => ({ ...m, hata: kontrol.signal.aborted ? "Durduruldu." : hataMesaji(e) }));
    } finally { setSuruyor(false); iptal.current = null; }
  };
  const yeni = () => { setSohbetId(null); setIletiler([]); setGecmis(null); setHata(null); yazi.current?.focus(); };
  const gecmisAc = () => { if (gecmis) setGecmis(null); else istek<{ liste: SohbetOzeti[] }>("GET", "/api/ai/sohbetler").then((r) => setGecmis(r.liste), (e) => setHata(hataMesaji(e))); };
  const sohbetAc = (id: number) => istek<{ mesajlar: Ileti[] }>("GET", `/api/ai/sohbetler/${id}`).then((r) => { altta.current = true; setSohbetId(id); setIletiler(birlestir(r.mesajlar)); setGecmis(null); setHata(null); }, (e) => setHata(hataMesaji(e)));
  const sil = (id: number) => istek("DELETE", `/api/ai/sohbetler/${id}`).then(() => { setGecmis((l) => l?.filter((x) => x.id !== id) ?? null); if (id === sohbetId) { setSohbetId(null); setIletiler([]); } }, (e) => setHata(hataMesaji(e)));

  const komutlar = /^\/[a-z]*$/.test(metin) ? (durum?.komutlar ?? []).filter((k) => `/${k.komut}`.startsWith(metin)) : [];
  const komutSec = (k: string) => { setMetin(`/${k} `); yazi.current?.focus(); };

  return (
    <aside aria-label="Asistan" className={cn("flex min-h-0 shrink-0 flex-col border-l bg-card text-sm", genis ? "w-[44rem] max-w-[60vw]" : "w-96", !acik && "hidden")}
      onKeyDown={(e) => { if (e.key === "Escape" && !suruyor) kapat(); }}>
      <div className="flex h-11 shrink-0 items-center gap-1 border-b px-3">
        <Sparkles className="size-4 text-primary" /><span className="mr-auto font-semibold">Asistan</span>
        <Button size="icon-sm" variant="ghost" title="Yeni sohbet" aria-label="Yeni sohbet" disabled={suruyor} onClick={yeni}><Plus /></Button>
        <Button size="icon-sm" variant="ghost" title="Önceki sohbetler" aria-label="Önceki sohbetler" disabled={suruyor} onClick={gecmisAc}><History /></Button>
        <Button size="icon-sm" variant="ghost" title={genis ? "Daralt" : "Genişlet"} aria-label={genis ? "Daralt" : "Genişlet"} onClick={() => setGenis(!genis)}>{genis ? <Minimize2 /> : <Maximize2 />}</Button>
        <Button size="icon-sm" variant="ghost" title="Kapat (Ctrl I)" aria-label="Kapat" onClick={kapat}><X /></Button>
      </div>

      <div ref={kaydirma} className="min-h-0 flex-1 overflow-y-auto p-3" onScroll={(e) => { const k = e.currentTarget; altta.current = k.scrollHeight - k.scrollTop - k.clientHeight < 40; }}>
        {hata && <p role="alert" className="mb-3 text-destructive">{hata}</p>}
        {gecmis ? (
          <div className="space-y-1">
            {gecmis.map((s) => (
              <div key={s.id} className="group flex items-center gap-1 rounded-lg hover:bg-accent">
                <button className="min-w-0 flex-1 px-2 py-2 text-left" onClick={() => void sohbetAc(s.id)}><span className="block truncate">{s.baslik}</span><span className="text-xs text-muted-foreground">{zaman.format(new Date(s.son))}</span></button>
                <Button size="icon-sm" variant="ghost" title="Sohbeti sil" aria-label={`Sohbeti sil: ${s.baslik}`} onClick={() => void sil(s.id)}><Trash2 /></Button>
              </div>
            ))}
            {!gecmis.length && <p className="py-6 text-center text-muted-foreground">Henüz sohbet yok.</p>}
          </div>
        ) : durum && !durum.hazir ? (
          <p className="rounded-lg border border-dashed p-3 text-muted-foreground">Asistan bu hesap için henüz açılmadı. Yönetici sunucuya yapay zekâ bağlantısını ekleyip hizmeti yeniden başlatınca açılır.</p>
        ) : !iletiler.length && durum ? (
          <div className="space-y-3">
            <p className="text-muted-foreground">Bordro, izin, personel ve raporlar hakkında soru sorun. Yalnız sizin görebildiğiniz verileri okur, hiçbir kaydı değiştirmez.</p>
            {durum.komutlar.map((k) => (
              <button key={k.komut} className="block w-full rounded-lg border px-3 py-2 text-left hover:border-ring hover:bg-accent" onClick={() => komutSec(k.komut)}>
                <span className="font-medium">{k.baslik}</span> <span className="font-mono text-xs text-muted-foreground">/{k.komut}</span>
                <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{k.aciklama}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="space-y-4" aria-live="polite">
            {iletiler.map((m, i) => m.rol === "user" ? (
              <div key={i} className="ml-8 whitespace-pre-wrap break-words rounded-xl bg-accent px-3 py-2 text-accent-foreground">{m.metin}</div>
            ) : (
              <div key={i} className="space-y-2">
                {m.metin && <BicimliMetin metin={m.metin} />}
                {!!m.altGorevler?.length && <ul className="space-y-0.5 border-l-2 pl-2 text-xs text-muted-foreground">{m.altGorevler.map((a, j) => <li key={j}>Alt görev: {a}</li>)}</ul>}
                {suruyor && i === iletiler.length - 1 && <div className="flex items-center gap-2 text-muted-foreground"><Loader2 className="size-4 animate-spin" />{m.araclar.length && !m.metin ? `${m.araclar.at(-1)!.etiket} okunuyor` : "Yazıyor"}</div>}
                {m.hata && <p className="text-destructive">{m.hata}</p>}
                {m.araclar.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground"><span>Kaynak:</span>
                    {tekil(m.araclar).map((k) => k.sayfa && modulGorunur(k.sayfa)
                      ? <button key={k.etiket} className="rounded-full border px-2 py-0.5 hover:border-ring hover:text-foreground" title="Ekranı aç" onClick={() => git(k.sayfa!)}>{k.etiket}</button>
                      : <span key={k.etiket} className="rounded-full border border-dashed px-2 py-0.5">{k.etiket}</span>)}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="relative shrink-0 border-t p-3">
        {komutlar.length > 0 && (
          <div className="absolute inset-x-3 bottom-full mb-1 overflow-hidden rounded-lg border bg-popover shadow-md">
            {komutlar.map((k) => <button key={k.komut} className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-accent" onClick={() => komutSec(k.komut)}><span className="font-mono text-xs">/{k.komut}</span><span className="truncate text-muted-foreground">{k.baslik}</span></button>)}
          </div>
        )}
        <div className="flex items-end gap-2">
          <textarea ref={yazi} aria-label="Asistana soru" rows={2} maxLength={20000} value={metin} disabled={!durum?.hazir} placeholder="Sorunuzu yazın, / ile hazır işler"
            className="max-h-40 min-h-14 flex-1 resize-none rounded-lg border bg-background px-3 py-2 outline-none [field-sizing:content] focus:border-ring disabled:opacity-50"
            onChange={(e) => setMetin(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Tab" && komutlar[0]) { e.preventDefault(); komutSec(komutlar[0].komut); }
              else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void gonder(metin); }
            }} />
          {suruyor
            ? <Button size="icon" variant="outline" title="Durdur" aria-label="Durdur" onClick={() => iptal.current?.abort()}><Square /></Button>
            : <Button size="icon" title="Gönder (Enter)" aria-label="Gönder" disabled={!metin.trim() || !durum?.hazir} onClick={() => void gonder(metin)}><SendHorizontal /></Button>}
        </div>
        {durum?.ajan && !durum.yalnizAjan && (
          <label className="mt-1.5 flex w-fit cursor-pointer items-center gap-1.5 text-xs" title="Çok adımlı işler için: işi parçalara böler, birkaç dakika sürebilir. Bu sırada paneli gizleyebilirsiniz, sayfayı kapatmayın.">
            <input type="checkbox" className="accent-primary" checked={uzunIs} disabled={suruyor} onChange={(e) => setUzunIs(e.target.checked)} />Uzun iş (Claude Agent)
          </label>
        )}
        <p className="mt-1.5 truncate text-[11px] text-muted-foreground">{firma ? firma.unvan : "Tüm firmalar"} · TC ve IBAN yapay zekâya gönderilmez{durum?.uyelikle && (durum.yalnizAjan || uzunIs) ? " · Claude üyeliği" : ""}</p>
      </div>
    </aside>
  );
}

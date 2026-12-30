/** Performans notları: yıl başına kişi başına bir harf. Tek tek seçilir ya da Excel'den "sicil, not" olarak yapıştırılır. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { ClipboardPaste } from "lucide-react";
import { toast } from "sonner";
import type { PerformansGirdisi, PerformansSatiri } from "@bordro/db/kariyer";
import { HARF_ADI, HARFLER, type Harf } from "@bordro/db/ucret-bant";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { useVeriTazele } from "@/lib/tazele";
import { useCalisma } from "../../calisma";
import { useSaltOkunur } from "../../uygulama";
import { BilgiSeridi, FiltreCubugu, KpiKart, OrnekTablo } from "../yanhaklar/YanHaklarOrtak";

const SAYFA = 200;
const sec = "h-7 rounded-md border bg-background px-2 text-xs";
const buYil = (): number => Number(new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" }).slice(0, 4));

/** "sicil <sekme|;|,|boşluk> harf" satırları; sicili listede bir kez bulunmayan satır hatalı sayılır. */
export function notlariOku(metin: string, kisiler: readonly PerformansSatiri[]): { notlar: PerformansGirdisi[]; hatalar: string[] } {
  const sicil = new Map<string, PerformansSatiri[]>();
  for (const k of kisiler) if (k.sicilNo?.trim()) sicil.set(k.sicilNo.trim(), [...(sicil.get(k.sicilNo.trim()) ?? []), k]);
  const notlar = new Map<number, PerformansGirdisi>(), hatalar: string[] = [];
  metin.split(/\r?\n/).forEach((s, i) => {
    if (!s.trim()) return;
    const m = /^\s*(.+?)[\t;, ]+([A-Da-d])\s*$/.exec(s), l = m ? sicil.get(m[1]!.trim()) : undefined, no = `${i + 1}. satır`;
    if (!m) hatalar.push(`${no}: "sicil not" biçiminde değil`);
    else if (!l) hatalar.push(`${no}: ${m[1]!.trim()} sicili bulunamadı`);
    else if (l.length > 1) hatalar.push(`${no}: ${m[1]!.trim()} sicili ${l.length} kişide var, üstten firmayı seçin`);
    else if (notlar.has(l[0]!.personelId)) hatalar.push(`${no}: ${m[1]!.trim()} sicili ikinci kez yazılmış`);
    else notlar.set(l[0]!.personelId, { personelId: l[0]!.personelId, harf: m[2]!.toUpperCase() as Harf, aciklama: l[0]!.aciklama });
  });
  return { notlar: [...notlar.values()], hatalar };
}

export function NotSekmesi() {
  const { firma } = useCalisma();
  const saltOkunur = useSaltOkunur();
  const [yil, setYil] = useState(buYil());
  const [liste, setListe] = useState<PerformansSatiri[] | null>(null);
  const [ara, setAra] = useState("");
  const [suz, setSuz] = useState<"" | "YOK" | Harf>("");
  const [sinir, setSinir] = useState(SAYFA);
  const [yapistir, setYapistir] = useState<string | null>(null);
  const yukle = useCallback(async () => { setListe(await window.api["kariyer:notlar"](yil)); }, [yil]);
  useEffect(() => { yukle().catch((e) => toast.error(hataMesaji(e))); }, [yukle]);
  useVeriTazele(yukle);
  const kapsam = useMemo(() => (liste ?? []).filter((k) => !firma || k.firmaId === firma.id), [liste, firma]);
  const gorunen = useMemo(() => {
    const q = ara.trim().toLocaleLowerCase("tr");
    return kapsam.filter((k) => (!suz || (suz === "YOK" ? !k.harf : k.harf === suz)) && (!q || `${k.ad} ${k.soyad} ${k.sicilNo ?? ""} ${k.gorev ?? ""} ${k.lokasyonAd ?? ""}`.toLocaleLowerCase("tr").includes(q)));
  }, [kapsam, ara, suz]);
  const okunan = useMemo(() => (yapistir === null ? null : notlariOku(yapistir, kapsam)), [yapistir, kapsam]);
  if (!liste) return <div className="p-4 text-sm text-muted-foreground">Yükleniyor…</div>;

  const kaydet = async (notlar: PerformansGirdisi[]): Promise<boolean> => {
    try {
      const r = await window.api["kariyer:notKaydet"](yil, notlar);
      const m = new Map(notlar.map((n) => [n.personelId, n]));
      setListe((l) => l && l.map((k) => { const n = m.get(k.personelId); return n ? { ...k, harf: n.harf, aciklama: n.harf ? n.aciklama : null } : k; }));
      if (notlar.length > 1) toast.success(`${r.degisen} kişinin ${yil} notu kaydedildi.`);
      return true;
    } catch (e) { toast.error(hataMesaji(e)); return false; }
  };
  const notlu = kapsam.filter((k) => k.harf).length;
  return (
    <>
      <FiltreCubugu>
        <label className="flex items-center gap-1">Yıl <select className={sec} value={yil} onChange={(e) => setYil(Number(e.target.value))}>{[0, 1, 2, 3].map((n) => <option key={n}>{buYil() - n}</option>)}</select></label>
        <Input className="h-7 w-64 text-xs" placeholder="Ad, sicil, görev, lokasyon ara" value={ara} onChange={(e) => { setAra(e.target.value); setSinir(SAYFA); }} />
        <select aria-label="Not süzgeci" className={sec} value={suz} onChange={(e) => { setSuz(e.target.value as typeof suz); setSinir(SAYFA); }}><option value="">Bütün notlar</option><option value="YOK">Notu olmayanlar</option>{HARFLER.map((h) => <option key={h}>{h}</option>)}</select>
        {!saltOkunur && <Button size="sm" variant="outline" className="ml-auto h-7 text-xs" onClick={() => setYapistir(yapistir === null ? "" : null)}><ClipboardPaste className="size-3.5" /> Excel'den yapıştır</Button>}
      </FiltreCubugu>
      {okunan && (
        <div className="space-y-2 rounded-lg border bg-card p-3 text-xs">
          <p>Excel'de sicil ve not sütunlarını (A, B, C, D) seçip kopyalayın, buraya yapıştırın. Var olan notların üzerine yazar.</p>
          <textarea autoFocus aria-label="Sicil ve notlar" className="h-32 w-full rounded-md border bg-background p-2 font-mono text-xs" placeholder={"1001\tA\n1002\tB"} value={yapistir ?? ""} onChange={(e) => setYapistir(e.target.value)} />
          {okunan.hatalar.length > 0 && <ul className="max-h-28 overflow-auto text-red-700 dark:text-red-400">{okunan.hatalar.map((h) => <li key={h}>{h}</li>)}</ul>}
          <div className="flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={() => setYapistir(null)}>Vazgeç</Button>
            <Button size="sm" disabled={!okunan.notlar.length} onClick={() => void kaydet(okunan.notlar).then((ok) => { if (ok) setYapistir(null); })}>{okunan.notlar.length} notu kaydet{okunan.hatalar.length ? `, ${okunan.hatalar.length} satırı atla` : ""}</Button></div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiKart etiket={`${yil} notu girilen`} deger={`${notlu} / ${kapsam.length}`} ton={kapsam.length && notlu === kapsam.length ? "yesil" : "normal"} alt={`${kapsam.length - notlu} kişi bekliyor`} />
        {HARFLER.map((h) => { const n = kapsam.filter((k) => k.harf === h).length; return <KpiKart key={h} etiket={`${h}: ${HARF_ADI[h]}`} deger={String(n)} alt={notlu ? `Not alanlar içinde payı %${Math.round((n / notlu) * 100)}` : ""} />; })}
      </div>
      <OrnekTablo baslik={`${yil} performans notları`} basliklar={[{ ad: "Personel" }, { ad: "Sicil" }, { ad: "Firma" }, { ad: "Görev" }, { ad: "Lokasyon" }, { ad: `${yil - 1}` }, { ad: `${yil} notu` }, { ad: "Açıklama" }]}
        altBilgi={<><span>{gorunen.length} kişi</span>{gorunen.length > sinir && <Button size="sm" variant="ghost" className="h-6 text-xs" onClick={() => setSinir((x) => x + SAYFA)}>Daha fazla göster ({gorunen.length - sinir})</Button>}</>}>
        {gorunen.slice(0, sinir).map((k) => (
          <tr key={k.personelId} className="hover:bg-accent/40">
            <td className="px-3 py-1 font-medium">{k.ad} {k.soyad}</td><td className="px-3 py-1 tabular text-muted-foreground">{k.sicilNo ?? "—"}</td><td className="px-3 py-1 text-muted-foreground">{k.firmaKod}</td><td className="px-3 py-1">{k.gorev ?? "—"}</td><td className="px-3 py-1 text-muted-foreground">{k.lokasyonAd ?? "—"}</td><td className="px-3 py-1">{k.oncekiHarf ?? "—"}</td>
            <td className="px-3 py-1"><select aria-label={`${k.ad} ${k.soyad} notu`} disabled={saltOkunur} className="h-6 rounded border bg-background px-1 text-xs font-semibold" value={k.harf ?? ""} onChange={(e) => void kaydet([{ personelId: k.personelId, harf: (e.target.value || null) as Harf | null, aciklama: k.aciklama }])}><option value="">—</option>{HARFLER.map((h) => <option key={h}>{h}</option>)}</select></td>
            <td className="px-3 py-1"><input key={k.aciklama ?? ""} aria-label={`${k.ad} ${k.soyad} açıklama`} disabled={saltOkunur || !k.harf} maxLength={1000} className="h-6 w-full min-w-48 rounded border border-transparent bg-transparent px-1 text-xs hover:border-border" defaultValue={k.aciklama ?? ""} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
              onBlur={(e) => { const v = e.currentTarget.value.trim() || null; if (v !== k.aciklama) void kaydet([{ personelId: k.personelId, harf: k.harf, aciklama: v }]); }} /></td>
          </tr>
        ))}
      </OrnekTablo>
      <BilgiSeridi>Nota göre zam bu notları kullanır: {buYil() + 1} zammı {buYil()} notlarına bakar. Notlar kişisel veridir; yalnız bu ekrana izni olanlar görür ve her değişiklik denetim izine yazılır.</BilgiSeridi>
    </>
  );
}

/** Yapıt: Karşılaştırma. İki tabloyu (ay/ay, sürüm/sürüm, Python çıktısı) anahtar sütuna göre kıyaslar: eklenen, çıkan, değişen. */
import { useEffect, useMemo, useState } from "react";
import { farkHesapla, farkKaynagi, farkSutunlari } from "./hesap";
import { Alan, KaynakYok, sel } from "./ortak";
import { biçim, type Baglam, type Kaynak } from "./tipler";

export function Karsilastirma({ yapitAd, baglam, onKaynak, aktif }: { yapitAd: string; baglam: Baglam; onKaynak: (k: Kaynak[]) => void; aktif: boolean }) {
  const ks = baglam.kaynaklar;
  const [a, setA] = useState(""); const [b, setB] = useState("");
  const [anahtar, setAnahtar] = useState(""); const [deger, setDeger] = useState("");
  const A = ks.find((k) => k.ad === a) ?? ks[0]; const B = ks.find((k) => k.ad === b) ?? ks[1] ?? ks[0];
  const { ortak, an, dv } = useMemo(() => farkSutunlari(A, B, anahtar, deger), [A, B, anahtar, deger]);

  const fark = useMemo(() => farkHesapla(A, B, an, dv), [A, B, an, dv]);

  useEffect(() => {
    onKaynak(A && B ? [farkKaynagi(yapitAd, fark)] : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fark, yapitAd]);

  if (ks.length < 1) return <div className={aktif ? "flex min-h-0 flex-1 flex-col" : "hidden"}><KaynakYok /></div>;
  const say = (d: string) => fark.filter((x) => x.durum === d).length;
  return (
    <div className={aktif ? "flex min-h-0 flex-1 flex-col gap-3 overflow-auto" : "hidden"}>
      <div className="flex flex-wrap items-end gap-3 rounded-md border bg-card p-3">
        <Alan ad="A (önceki)"><select className={sel} value={A?.ad} onChange={(e) => setA(e.target.value)}>{ks.map((k) => <option key={k.id} value={k.ad}>{k.ad}</option>)}</select></Alan>
        <Alan ad="B (yeni)"><select className={sel} value={B?.ad} onChange={(e) => setB(e.target.value)}>{ks.map((k) => <option key={k.id} value={k.ad}>{k.ad}</option>)}</select></Alan>
        <Alan ad="Anahtar sütun"><select className={sel} value={an} onChange={(e) => setAnahtar(e.target.value)}>{ortak.map((x) => <option key={x}>{x}</option>)}</select></Alan>
        <Alan ad="Karşılaştırılan sütun"><select className={sel} value={dv} onChange={(e) => setDeger(e.target.value)}>{ortak.map((x) => <option key={x}>{x}</option>)}</select></Alan>
        <div className="flex gap-2 text-xs"><span className="rounded-md border px-2 py-1">Eklendi <b>{say("Eklendi")}</b></span><span className="rounded-md border px-2 py-1">Çıktı <b>{say("Çıktı")}</b></span><span className="rounded-md border px-2 py-1">Değişti <b>{say("Değişti")}</b></span></div>
      </div>
      {ortak.length === 0 ? <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">İki tabloda ortak sütun adı yok. Aynı başlıklara sahip iki tablo seçin (örn. iki ayın maaş tablosu).</div> : (
        <div className="min-h-0 flex-1 overflow-auto rounded-md border bg-card"><table className="tablo"><thead><tr><th>Kayıt</th><th>Durum</th><th className="sag">A</th><th className="sag">B</th><th className="sag">Fark</th></tr></thead>
          <tbody>{fark.map((x, i) => <tr key={i}><td>{x.k}</td><td className={x.durum === "Çıktı" ? "text-destructive" : x.durum === "Eklendi" ? "text-success" : ""}>{x.durum}</td><td className="sag">{typeof x.a === "number" ? biçim(x.a) : x.a}</td><td className="sag">{typeof x.b === "number" ? biçim(x.b) : x.b}</td><td className="sag font-semibold">{x.f === null ? "" : biçim(x.f)}</td></tr>)}
            {fark.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-muted-foreground">Fark yok.</td></tr>}</tbody></table></div>
      )}
    </div>
  );
}

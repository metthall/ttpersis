/** 15 günlük fatura mutabakatı: puantajdan hesaplanan hizmet bedeli ↔ kesilen e-fatura (matrah, KDV, tevkifat, ödenecek). */
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { FileUp, Save, Trash2, Wand2 } from "lucide-react";
import type { TaseronDonemHesabi, TaseronFaturaSatiri, TaseronOzeti } from "../../../../shared/api";
import { Onay } from "@/components/Onay";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { kurustanMetin, metindenKurus, tarihGoster } from "@/lib/dogrulama";
import { useSaltOkunur } from "../../uygulama";
import { Alan, Bilgi, DonemSecici, IliskiSecici, Rozet, donemBasi, donemBitisi, donemMetni, kurusTl, type DonemDurumu } from "./ortak";

const bosForm = { no: "", tarih: "", matrah: "", kdv: "", tevkifat: "", odenecek: "", aciklama: "" };
const formdan = (f: TaseronFaturaSatiri | null) => f
  ? { no: f.faturaNo ?? "", tarih: f.tarih ?? "", matrah: kurustanMetin(f.matrahKurus), kdv: kurustanMetin(f.kdvKurus), tevkifat: kurustanMetin(f.tevkifatKurus), odenecek: kurustanMetin(f.odenecekKurus), aciklama: f.aciklama ?? "" }
  : bosForm;

function FarkRozeti({ fark }: { fark: number | null }) {
  if (fark === null) return null;
  return fark === 0 ? <Rozet ton="yesil">uyumlu</Rozet> : <Rozet ton="tehlike">{fark > 0 ? "+" : "−"}{kurusTl(Math.abs(fark))}</Rozet>;
}

export function FaturaSekme({ ozet, iliskiId, iliskiSec, donem, donemDegisti, yenile }: {
  ozet: TaseronOzeti; iliskiId: number | null; iliskiSec: (id: number) => void; donem: DonemDurumu; donemDegisti: (d: DonemDurumu) => void; yenile: () => Promise<void>;
}) {
  const saltOkunur = useSaltOkunur();
  const il = ozet.iliskiler.find((i) => i.iliskiId === iliskiId) ?? null;
  const bas = donemBasi(donem.ay, donem.yari);
  const [veri, setVeri] = useState<TaseronDonemHesabi | null>(null);
  const [liste, setListe] = useState<TaseronFaturaSatiri[]>([]);
  const [f, setF] = useState(bosForm);
  const [silOnay, setSilOnay] = useState(false);

  const yukle = useCallback(async () => {
    if (!iliskiId) { setVeri(null); setListe([]); return; }
    const [v, l] = await Promise.all([window.api["taseron:donem"](iliskiId, bas), window.api["taseron:faturalar"](iliskiId)]);
    setVeri(v);
    setListe(l);
    setF(formdan(v.fatura));
  }, [iliskiId, bas]);
  useEffect(() => { void yukle().catch((e) => toast.error(hataMesaji(e))); }, [yukle]);

  const kur = (m: string) => { try { return m.trim() ? metindenKurus(m) : 0; } catch { return NaN; } };
  const girilen = { matrah: kur(f.matrah), kdv: kur(f.kdv), tevkifat: kur(f.tevkifat), odenecek: kur(f.odenecek) };
  const h = veri?.hesap ?? null;
  const fark = h ? {
    matrah: girilen.matrah - h.matrahKurus, kdv: girilen.kdv - h.kdvKurus, tevkifat: girilen.tevkifat - h.tevkifatKurus, odenecek: girilen.odenecek - h.odenecekKurus,
  } : null;
  const girisVar = !!(f.matrah || f.odenecek);
  const matrahKendi = girilen.matrah + girilen.kdv - girilen.tevkifat;

  const pdfOku = async () => {
    try {
      const r = await window.api["taseron:faturaDosyaOku"]();
      if (!r) return;
      const x = r.fatura;
      setF({ ...f, no: x.faturaNo ?? "", tarih: x.tarih ?? "", matrah: kurustanMetin(x.matrahKurus), kdv: kurustanMetin(x.kdvKurus), tevkifat: kurustanMetin(x.tevkifatKurus ?? 0), odenecek: kurustanMetin(x.odenecekKurus) });
      toast.success(`${r.dosya} okundu${x.alici ? ` (${x.alici})` : ""}; kontrol edip kaydedin.`);
    } catch (e) { toast.error(hataMesaji(e)); }
  };
  const hesaplananiYaz = () => {
    if (!h) return;
    setF({ ...f, matrah: kurustanMetin(h.matrahKurus), kdv: kurustanMetin(h.kdvKurus), tevkifat: kurustanMetin(h.tevkifatKurus), odenecek: kurustanMetin(h.odenecekKurus) });
  };
  const kaydet = async () => {
    if (!iliskiId) return;
    try {
      if ([girilen.matrah, girilen.kdv, girilen.tevkifat, girilen.odenecek].some(Number.isNaN)) throw new Error("Tutar alanlarından biri geçersiz");
      await window.api["taseron:faturaKaydet"]({
        iliskiId, bas, bit: donemBitisi(bas), faturaNo: f.no || null, tarih: f.tarih || null, matrahKurus: girilen.matrah, kdvKurus: girilen.kdv,
        tevkifatKurus: girilen.tevkifat, odenecekKurus: girilen.odenecek, aciklama: f.aciklama || null,
      });
      toast.success("Fatura kaydedildi");
      await Promise.all([yukle(), yenile()]);
    } catch (e) { toast.error(hataMesaji(e)); }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <IliskiSecici ozet={ozet} deger={iliskiId} degisti={iliskiSec} />
        <DonemSecici deger={donem} degisti={donemDegisti} />
        <Bilgi>Her fatura 15 günlüktür: ayın 1–15'i ve 16'sı–ay sonu için ayrı fatura kesilir.</Bilgi>
      </div>
      {!il ? <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">Önce bir taşeron seçin.</div> : (
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="rounded-lg border bg-card">
            <div className="flex items-center justify-between border-b px-4 py-2"><div className="text-sm font-semibold">Hesaplanan — {donemMetni(bas)}</div>{veri?.surum && <span className="text-[11px] text-muted-foreground">sürüm {tarihGoster(veri.surum.gecerliFrom)}</span>}</div>
            {!h ? <div className="p-4 text-sm text-muted-foreground">{veri?.surum ? "Bu dönemde puantaj yok." : "Geçerli fiyat sürümü yok."}</div> : (
              <div className="text-sm">
                {[
                  ["Çalışılan kişi-gün", String(h.toplamGun)],
                  ["Mesai saati", String(h.toplamMesaiSaat).replace(".", ",")],
                  ["Gün bedeli", kurusTl(h.gunTutarKurus)],
                  ["Mesai bedeli", kurusTl(h.mesaiTutarKurus)],
                  ["Hizmet bedeli (matrah)", kurusTl(h.matrahKurus)],
                  [`KDV %${veri!.surum!.parametre.kdvOrani}`, kurusTl(h.kdvKurus)],
                  [`Tevkifat ${veri!.surum!.parametre.tevkifat ? `${veri!.surum!.parametre.tevkifat.pay}/${veri!.surum!.parametre.tevkifat.payda}` : "yok"}`, `− ${kurusTl(h.tevkifatKurus)}`],
                ].map(([e, d]) => <div key={e} className="flex justify-between border-b px-4 py-1.5"><span className="text-muted-foreground">{e}</span><span className="tabular">{d}</span></div>)}
                <div className="flex justify-between bg-muted/50 px-4 py-2 font-semibold"><span>Ödenecek tutar</span><span className="tabular">{kurusTl(h.odenecekKurus)}</span></div>
                {h.uyarilar.map((u) => <div key={u} className="border-t px-4 py-1.5 text-xs text-amber-700">{u}</div>)}
              </div>
            )}
          </div>
          <div className="rounded-lg border bg-card">
            <div className="flex items-center justify-between border-b px-4 py-2"><div className="text-sm font-semibold">Kesilen fatura</div>
              <div className="flex gap-1.5">
                <Button size="sm" variant="outline" disabled={saltOkunur} onClick={() => void pdfOku()}><FileUp className="size-3.5" /> PDF'den oku</Button>
                <Button size="sm" variant="outline" disabled={saltOkunur || !h} onClick={hesaplananiYaz}><Wand2 className="size-3.5" /> Hesaplananı yaz</Button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 p-4">
              <Alan etiket="Fatura no"><Input value={f.no} onChange={(e) => setF({ ...f, no: e.target.value })} /></Alan>
              <Alan etiket="Fatura tarihi"><Input type="date" value={f.tarih} onChange={(e) => setF({ ...f, tarih: e.target.value })} /></Alan>
              {([["matrah", "Hizmet bedeli (matrah)", fark?.matrah], ["kdv", "KDV", fark?.kdv], ["tevkifat", "KDV tevkifatı", fark?.tevkifat], ["odenecek", "Ödenecek tutar", fark?.odenecek]] as const).map(([k, e, fk]) => (
                <Alan key={k} etiket={e}>
                  <div className="flex items-center gap-2"><Input className="text-right tabular" value={f[k]} onChange={(ev) => setF({ ...f, [k]: ev.target.value })} placeholder="0,00" />
                    {girisVar && fk !== undefined && !Number.isNaN(fk) && <FarkRozeti fark={fk} />}</div>
                </Alan>
              ))}
              {girisVar && !Number.isNaN(matrahKendi) && matrahKendi !== girilen.odenecek && (
                <div className="col-span-2 text-xs text-amber-700">Faturanın kendi içinde tutarsızlık: matrah + KDV − tevkifat = {kurusTl(matrahKendi)}, ödenecek {kurusTl(girilen.odenecek)}.</div>
              )}
              {f.tarih && (f.tarih < bas || f.tarih > `${donemBitisi(bas).slice(0, 7)}-31`) && <div className="col-span-2 text-xs text-amber-700">Fatura tarihi bu dönemin dışında görünüyor; doğru dönemi seçtiğinizden emin olun.</div>}
              <Alan etiket="Not" className="col-span-2"><Input value={f.aciklama} onChange={(e) => setF({ ...f, aciklama: e.target.value })} /></Alan>
              <div className="col-span-2 flex justify-between">
                <Button variant="outline" size="sm" disabled={saltOkunur || !veri?.fatura} onClick={() => setSilOnay(true)}><Trash2 className="size-3.5" /> Faturayı sil</Button>
                <Button size="sm" disabled={saltOkunur || !girisVar} onClick={() => void kaydet()}><Save className="size-3.5" /> Kaydet</Button>
              </div>
            </div>
          </div>
          <div className="rounded-lg border bg-card lg:col-span-2">
            <div className="border-b px-4 py-2 text-sm font-semibold">Kayıtlı faturalar</div>
            <table className="w-full text-sm">
              <thead className="text-left text-[11px] text-muted-foreground"><tr><th className="px-4 py-1.5">Dönem</th><th>No</th><th>Tarih</th><th className="text-right">Matrah</th><th className="text-right">Ödenecek</th><th /></tr></thead>
              <tbody>
                {liste.map((x) => (
                  <tr key={x.id} className="border-t hover:bg-muted/40">
                    <td className="px-4 py-1.5">{donemMetni(x.bas)}</td><td>{x.faturaNo}</td><td>{tarihGoster(x.tarih)}</td>
                    <td className="text-right tabular">{kurusTl(x.matrahKurus)}</td><td className="text-right tabular">{kurusTl(x.odenecekKurus)}</td>
                    <td className="pr-3 text-right"><button className="text-xs text-primary hover:underline" onClick={() => donemDegisti({ ay: x.bas.slice(0, 7), yari: x.bas.endsWith("-01") ? 1 : 2 })}>Aç</button></td>
                  </tr>
                ))}
                {liste.length === 0 && <tr><td colSpan={6} className="p-4 text-center text-xs text-muted-foreground">Kayıtlı fatura yok.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <Onay acik={silOnay} kapat={() => setSilOnay(false)} baslik="Fatura kaydı silinsin mi?" aciklama="Yalnız bu uygulamadaki fatura kaydı silinir; puantaj etkilenmez." onayla={async () => {
        try { await window.api["taseron:faturaSil"](veri!.fatura!.id); await Promise.all([yukle(), yenile()]); } catch (e) { toast.error(hataMesaji(e)); }
      }} />
    </div>
  );
}

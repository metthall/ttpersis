/** Gün gün puantaj: Excel'den içe aktarma (önizleme + yer eşleme), elle satır, sözleşme sürümüyle hesaplanan tutarlar. */
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ColDef } from "ag-grid-community";
import { toast } from "sonner";
import { FileSpreadsheet, Pencil, Plus, Trash2 } from "lucide-react";
import type { TaseronPersonel } from "../../../../shared/tablolar";
import type { TaseronDonemHesabi, TaseronFirmaSatiri, TaseronOzeti, TaseronPuantajSatiri } from "../../../../shared/api";
import type { TaseronPuantajDosyaOnizleme } from "../../../../shared/api";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { VeriTablosu } from "@/components/VeriTablosu";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { ISLEM_KOLONU, ORTA_KOLON, SAYI_KOLONU } from "@/lib/grid";
import { tarihGoster } from "@/lib/dogrulama";
import { useSaltOkunur } from "../../uygulama";
import { Alan, Bilgi, DonemSecici, IliskiSecici, Kpi, Rozet, donemBasi, donemMetni, kurusTl, type DonemDurumu } from "./ortak";

function AktarimPenceresi({ iliski, on, kapat, yenile }: { iliski: TaseronFirmaSatiri; on: TaseronPuantajDosyaOnizleme; kapat: () => void; yenile: () => Promise<void> }) {
  const o = on.onizleme;
  const [gruplar, setGruplar] = useState(() => Object.fromEntries(o.yerler.map((y) => [y.ad, y.grup])));
  const [yazan, setYazan] = useState(false);
  const yeniKisi = o.kisiler.filter((k) => !k.var).length;
  const aktar = async () => {
    setYazan(true);
    try {
      const s = await window.api["taseron:puantajAktar"](iliski.iliskiId, on.anahtar, o.yerler.map((y) => ({ ad: y.ad, yerId: y.yerId, grup: gruplar[y.ad] ?? "A" })));
      toast.success(`${s.yazilan} satır yazıldı${s.silinen ? `, ${s.silinen} eski satır değiştirildi` : ""}${s.yeniKisi ? `, ${s.yeniKisi} yeni kişi` : ""}${s.yeniYer ? `, ${s.yeniYer} yeni yer` : ""}`);
      await yenile();
      kapat();
    } catch (e) {
      toast.error(hataMesaji(e));
      setYazan(false);
    }
  };
  return (
    <Dialog open onOpenChange={(a) => !a && !yazan && kapat()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Puantaj aktarımı — {iliski.taseron}</DialogTitle>
          <DialogDescription>{on.dosya}: {o.satir} satır, {tarihGoster(o.bas)} – {tarihGoster(o.bit)}, Excel toplamı {kurusTl(o.excelToplamKurus)}.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="rounded-md border">
            <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-medium">Çalışma yerleri</div>
            {o.yerler.map((y) => (
              <div key={y.ad} className="flex items-center justify-between gap-3 border-b px-3 py-1.5 text-sm last:border-0">
                <span>{y.ad || <i>(boş)</i>} <span className="text-xs text-muted-foreground">· {y.satir} satır</span></span>
                {y.yerId ? <Rozet ton="yesil">mevcut yer · grup {y.grup}</Rozet> : (
                  <span className="flex items-center gap-2 text-xs">yeni yer — fiyat grubu <Input className="h-7 w-16" value={gruplar[y.ad] ?? "A"} onChange={(e) => setGruplar({ ...gruplar, [y.ad]: e.target.value })} /></span>
                )}
              </div>
            ))}
          </div>
          <div className="text-xs text-muted-foreground">{o.kisiler.length} kişi ({yeniKisi} yeni açılacak): {o.kisiler.slice(0, 8).map((k) => `${k.ad} (${k.gun})`).join(", ")}{o.kisiler.length > 8 ? "…" : ""}</div>
          {o.mevcutSatir > 0 && <Bilgi>Bu tarih aralığında daha önce Excel'den aktarılmış <b>{o.mevcutSatir}</b> satır var; bu dosyanın satırlarıyla <b>değiştirilecek</b>. Elle girilen satırlara dokunulmaz. Aktarım öncesi otomatik yedek alınır.</Bilgi>}
          {o.mukerrer.length > 0 && <div className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">{o.mukerrer.length} kişi-gün aynı yerde birden fazla satırda var (hepsi sayılır): {o.mukerrer.slice(0, 4).map((m) => `${m.ad} ${tarihGoster(m.tarih)}`).join(", ")}{o.mukerrer.length > 4 ? "…" : ""}</div>}
        </div>
        <DialogFooter><Button variant="outline" onClick={kapat} disabled={yazan}>Vazgeç</Button><Button onClick={() => void aktar()} disabled={yazan}>Aktar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SatirPenceresi({ iliski, satir, tarih, kapat, yenile }: { iliski: TaseronFirmaSatiri; satir: TaseronPuantajSatiri | null; tarih: string; kapat: () => void; yenile: () => Promise<void> }) {
  const [kisiler, setKisiler] = useState<TaseronPersonel[]>([]);
  const [kisi, setKisi] = useState<string | null>(satir ? String(satir.personelId) : null);
  const [yeniAd, setYeniAd] = useState("");
  const [yer, setYer] = useState<string | null>(satir?.yerId ? String(satir.yerId) : iliski.yerler[0] ? String(iliski.yerler[0].id) : null);
  const [t, setT] = useState(satir?.tarih ?? tarih);
  const [giris, setGiris] = useState(satir?.giris ?? "08:30");
  const [cikis, setCikis] = useState(satir?.cikis ?? "18:00");
  const [mesai, setMesai] = useState(satir?.mesaiSaat == null ? "" : String(satir.mesaiSaat).replace(".", ","));
  useEffect(() => { void window.api["kayit:liste"]("taseron_personel", { taseron_firma_id: iliski.taseronFirmaId }, ["ad_soyad"]).then(setKisiler); }, [iliski.taseronFirmaId]);
  const kaydet = async () => {
    try {
      let pid = kisi ? Number(kisi) : null;
      if (!pid) {
        if (!yeniAd.trim()) throw new Error("Kişi seçin ya da yeni kişi adı yazın");
        pid = await window.api["taseron:personelKaydet"]({ taseronFirmaId: iliski.taseronFirmaId, adSoyad: yeniAd });
      }
      const v = { personel_id: pid, yer_id: yer ? Number(yer) : null, tarih: t, giris: giris || null, cikis: cikis || null, mesai_saat: mesai.trim() ? Number(mesai.replace(",", ".")) : null };
      if (satir) await window.api["kayit:guncelle"]("taseron_puantaj", satir.id, v);
      else await window.api["kayit:ekle"]("taseron_puantaj", { ...v, iliski_id: iliski.iliskiId, kaynak: "elle" });
      await yenile();
      kapat();
    } catch (e) { toast.error(hataMesaji(e)); }
  };
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>{satir ? "Puantaj satırını düzenle" : "Puantaj satırı ekle"}</DialogTitle><DialogDescription>Tutar girilmez; sözleşme sürümüne göre hesaplanır.</DialogDescription></DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <Alan etiket="Kişi"><Secim deger={kisi} degisti={setKisi} secenekler={kisiler.map((k) => ({ deger: String(k.id), etiket: k.ad_soyad }))} bos="— yeni kişi —" /></Alan>
          <Alan etiket="Yeni kişi adı"><Input value={yeniAd} onChange={(e) => setYeniAd(e.target.value)} disabled={!!kisi} /></Alan>
          <Alan etiket="Çalıştığı yer"><Secim deger={yer} degisti={setYer} secenekler={iliski.yerler.map((y) => ({ deger: String(y.id), etiket: `${y.ad} (${y.grup})` }))} bos="— yersiz —" /></Alan>
          <Alan etiket="Tarih"><Input type="date" value={t} onChange={(e) => setT(e.target.value)} /></Alan>
          <Alan etiket="Giriş"><Input value={giris} onChange={(e) => setGiris(e.target.value)} placeholder="08:30" /></Alan>
          <Alan etiket="Çıkış"><Input value={cikis} onChange={(e) => setCikis(e.target.value)} placeholder="18:00" /></Alan>
          <Alan etiket="Mesai saati (boşsa çıkıştan hesaplanır)" className="col-span-2"><Input value={mesai} onChange={(e) => setMesai(e.target.value)} /></Alan>
        </div>
        <DialogFooter><Button variant="outline" onClick={kapat}>Vazgeç</Button><Button onClick={() => void kaydet()}>Kaydet</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PuantajSekme({ ozet, iliskiId, iliskiSec, donem, donemDegisti, yenile }: {
  ozet: TaseronOzeti; iliskiId: number | null; iliskiSec: (id: number) => void; donem: DonemDurumu; donemDegisti: (d: DonemDurumu) => void; yenile: () => Promise<void>;
}) {
  const saltOkunur = useSaltOkunur();
  const il = ozet.iliskiler.find((i) => i.iliskiId === iliskiId) ?? null;
  const bas = donemBasi(donem.ay, donem.yari);
  const [veri, setVeri] = useState<TaseronDonemHesabi | null>(null);
  const [ara, setAra] = useState("");
  const [on, setOn] = useState<TaseronPuantajDosyaOnizleme | null>(null);
  const [satirModal, setSatirModal] = useState<{ satir: TaseronPuantajSatiri | null } | null>(null);
  const [sil, setSil] = useState<TaseronPuantajSatiri | null>(null);

  const yukle = useCallback(async () => {
    if (!iliskiId) return setVeri(null);
    setVeri(await window.api["taseron:donem"](iliskiId, bas));
  }, [iliskiId, bas]);
  useEffect(() => { void yukle().catch((e) => toast.error(hataMesaji(e))); }, [yukle]);
  const hepsiniYenile = async () => { await Promise.all([yukle(), yenile()]); };

  const dosyaSec = async () => {
    if (!iliskiId) return;
    try {
      const r = await window.api["taseron:puantajDosyaSec"](iliskiId);
      if (r) setOn(r);
    } catch (e) { toast.error(hataMesaji(e)); }
  };

  const farkli = veri?.satirlar.filter((s) => s.excelTutarKurus != null && s.excelTutarKurus !== s.toplamKurus).length ?? 0;
  const kolonlar = useMemo<ColDef<TaseronPuantajSatiri>[]>(() => [
    { headerName: "Tarih", field: "tarih", width: 100, ...ORTA_KOLON, valueFormatter: (p) => tarihGoster(p.value as string) },
    { headerName: "Kişi", field: "ad", width: 190 },
    { headerName: "Yer", field: "yer", width: 150 },
    { headerName: "Giriş", field: "giris", width: 72, ...ORTA_KOLON },
    { headerName: "Çıkış", field: "cikis", width: 72, ...ORTA_KOLON },
    { headerName: "Mesai (sa)", field: "hesapMesaiSaat", width: 92, ...SAYI_KOLONU, valueFormatter: (p) => ((p.value as number) ? String(p.value).replace(".", ",") : "") },
    { headerName: "Gün ücreti", field: "gunTutarKurus", width: 110, ...SAYI_KOLONU, valueFormatter: (p) => kurusTl(p.value as number) },
    { headerName: "Mesai", field: "mesaiTutarKurus", width: 100, ...SAYI_KOLONU, valueFormatter: (p) => ((p.value as number) ? kurusTl(p.value as number) : "") },
    { headerName: "Toplam", field: "toplamKurus", width: 110, ...SAYI_KOLONU, cellClass: "font-semibold", valueFormatter: (p) => kurusTl(p.value as number) },
    { headerName: "Excel tutarı", field: "excelTutarKurus", width: 110, ...SAYI_KOLONU, valueFormatter: (p) => kurusTl(p.value as number | null),
      cellClass: (p) => (p.data && p.data.excelTutarKurus != null && p.data.excelTutarKurus !== p.data.toplamKurus ? "text-red-600" : "") },
    {
      headerName: "", width: 84, ...ISLEM_KOLONU,
      cellRenderer: (p: { data: TaseronPuantajSatiri }) => (
        <div className="flex items-center gap-1">
          <Button size="icon" variant="ghost" className="size-7" disabled={saltOkunur} onClick={() => setSatirModal({ satir: p.data })}><Pencil className="size-3.5" /></Button>
          <Button size="icon" variant="ghost" className="size-7" disabled={saltOkunur} onClick={() => setSil(p.data)}><Trash2 className="size-3.5" /></Button>
        </div>
      ),
    },
  ], [saltOkunur]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <IliskiSecici ozet={ozet} deger={iliskiId} degisti={iliskiSec} />
        <DonemSecici deger={donem} degisti={donemDegisti} />
        <div className="ml-auto flex gap-2">
          <Button size="sm" variant="outline" disabled={saltOkunur || !il} onClick={() => setSatirModal({ satir: null })}><Plus className="size-3.5" /> Satır ekle</Button>
          <Button size="sm" disabled={saltOkunur || !il} onClick={() => void dosyaSec()}><FileSpreadsheet className="size-3.5" /> Excel'den içe aktar</Button>
        </div>
      </div>
      {!il ? <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">Önce bir taşeron seçin.</div> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi etiket={`Kişi-gün (${donemMetni(bas)})`} deger={veri?.hesap?.toplamGun ?? veri?.satirlar.length ?? 0} alt={`${new Set(veri?.satirlar.map((s) => s.personelId)).size} kişi`} />
            <Kpi etiket="Mesai saati" deger={String(veri?.hesap?.toplamMesaiSaat ?? 0).replace(".", ",")} alt={kurusTl(veri?.hesap?.mesaiTutarKurus ?? 0)} />
            <Kpi etiket="Hesaplanan matrah" deger={veri?.hesap ? kurusTl(veri.hesap.matrahKurus) : "—"} alt={veri?.surum ? `Sürüm ${tarihGoster(veri.surum.gecerliFrom)}` : "fiyat sürümü yok"} ton={veri && !veri.surum ? "tehlike" : undefined} />
            <Kpi etiket="Excel tutarıyla fark" deger={farkli} alt="satır (Excel'deki tutar ≠ hesap)" ton={farkli ? "uyari" : undefined} />
          </div>
          {veri && !veri.surum && <Bilgi>Bu dönem için geçerli fiyat sürümü yok; tutarlar hesaplanamadı. "Sözleşme & Hesap" sekmesinden sürüm ekleyin.</Bilgi>}
          {veri?.hesap?.uyarilar.map((u) => <div key={u} className="rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">{u}</div>)}
          <div className="min-h-[320px] flex-1">
            <VeriTablosu<TaseronPuantajSatiri>
              baslik="Gün gün puantaj" altBaslik={`${il.taseron} · ${donemMetni(bas)}`} arama={ara} aramaDegisti={setAra} aramaGizle aramaYerTutucu="Kişi, yer ara…"
              rowData={veri?.satirlar ?? []} columnDefs={kolonlar} getRowId={(p) => String(p.data.id)} />
          </div>
        </>
      )}
      {il && on && <AktarimPenceresi iliski={il} on={on} kapat={() => setOn(null)} yenile={hepsiniYenile} />}
      {il && satirModal && <SatirPenceresi iliski={il} satir={satirModal.satir} tarih={bas} kapat={() => setSatirModal(null)} yenile={hepsiniYenile} />}
      <Onay acik={!!sil} kapat={() => setSil(null)} baslik="Satır silinsin mi?" aciklama={sil ? `${sil.ad} — ${tarihGoster(sil.tarih)}` : ""}
        onayla={async () => { try { await window.api["kayit:sil"]("taseron_puantaj", sil!.id); await hepsiniYenile(); } catch (e) { toast.error(hataMesaji(e)); } }} />
    </div>
  );
}

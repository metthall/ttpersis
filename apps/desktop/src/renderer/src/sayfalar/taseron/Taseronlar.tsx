/** Taşeron firmalar, hizmeti alan firmayla ilişkiler (eş çalışma), çalışma yerleri ve taşeron personel kartları. */
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Pencil, Plus, Trash2, Users } from "lucide-react";
import type { TaseronFirma, TaseronPersonel } from "../../../../shared/tablolar";
import type { TaseronFirmaSatiri, TaseronOzeti } from "../../../../shared/api";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { tarihGoster } from "@/lib/dogrulama";
import { useSaltOkunur } from "../../uygulama";
import { Alan, Bilgi, Rozet } from "./ortak";

const YENI = "__yeni__";

function TaseronPenceresi({ firmaId, kayit, kapat, yenile }: { firmaId: number; kayit: TaseronFirmaSatiri | null; kapat: () => void; yenile: () => Promise<void> }) {
  const [firmalar, setFirmalar] = useState<TaseronFirma[]>([]);
  const [secili, setSecili] = useState<string>(kayit ? String(kayit.taseronFirmaId) : YENI);
  const [ad, setAd] = useState(kayit?.taseron ?? "");
  const [vergiNo, setVergiNo] = useState(kayit?.vergiNo ?? "");
  const [hizmetTuru, setHizmetTuru] = useState("");
  const [yetkili, setYetkili] = useState("");
  const [telefon, setTelefon] = useState("");
  const [hizmet, setHizmet] = useState(kayit?.hizmet ?? "");
  const [baslangic, setBaslangic] = useState(kayit?.baslangic ?? "");
  const [bitis, setBitis] = useState(kayit?.bitis ?? "");
  const [aktif, setAktif] = useState(kayit ? kayit.aktif : true);
  useEffect(() => { void window.api["kayit:liste"]("taseron_firma", {}, ["ad"]).then(setFirmalar); }, []);

  const kaydet = async () => {
    try {
      let tfId = Number(secili);
      if (!kayit && secili === YENI) {
        if (!ad.trim()) throw new Error("Taşeron firma adı gerekli");
        tfId = await window.api["kayit:ekle"]("taseron_firma", { ad: ad.trim(), vergi_no: vergiNo.trim() || null, hizmet_turu: hizmetTuru.trim() || null, yetkili: yetkili.trim() || null, telefon: telefon.trim() || null });
      }
      if (kayit) {
        await window.api["kayit:guncelle"]("taseron_firma", kayit.taseronFirmaId, { ad: ad.trim(), vergi_no: vergiNo.trim() || null });
        await window.api["kayit:guncelle"]("taseron_iliski", kayit.iliskiId, { hizmet: hizmet.trim(), baslangic: baslangic || null, bitis: bitis || null, aktif: aktif ? 1 : 0 });
      } else {
        await window.api["kayit:ekle"]("taseron_iliski", { firma_id: firmaId, taseron_firma_id: tfId, hizmet: hizmet.trim(), baslangic: baslangic || null, bitis: bitis || null, aktif: 1 });
      }
      toast.success("Kaydedildi");
      await yenile();
      kapat();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };
  const yeniMi = !kayit && secili === YENI;
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{kayit ? "Taşeron ilişkisini düzenle" : "Taşeron ekle"}</DialogTitle>
          <DialogDescription>Aynı hizmette birden fazla taşeron çalışıyorsa her biri ayrı eklenir (eş çalışma).</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          {!kayit && (
            <Alan etiket="Taşeron firma" className="col-span-2">
              <Secim deger={secili} degisti={(v) => setSecili(v ?? YENI)} secenekler={[{ deger: YENI, etiket: "+ Yeni taşeron firma" }, ...firmalar.map((f) => ({ deger: String(f.id), etiket: f.ad }))]} />
            </Alan>
          )}
          {(yeniMi || kayit) && (
            <>
              <Alan etiket="Ünvan" className="col-span-2"><Input value={ad} onChange={(e) => setAd(e.target.value)} /></Alan>
              <Alan etiket="Vergi no"><Input value={vergiNo} onChange={(e) => setVergiNo(e.target.value)} /></Alan>
              {yeniMi && <Alan etiket="Hizmet türü"><Input value={hizmetTuru} onChange={(e) => setHizmetTuru(e.target.value)} placeholder="Personel tedariki, güvenlik…" /></Alan>}
              {yeniMi && <Alan etiket="Yetkili"><Input value={yetkili} onChange={(e) => setYetkili(e.target.value)} /></Alan>}
              {yeniMi && <Alan etiket="Telefon"><Input value={telefon} onChange={(e) => setTelefon(e.target.value)} /></Alan>}
            </>
          )}
          <Alan etiket="Bu firmadaki hizmet" className="col-span-2"><Input value={hizmet} onChange={(e) => setHizmet(e.target.value)} placeholder="Depo personeli, güvenlik, temizlik…" /></Alan>
          <Alan etiket="Başlangıç"><Input type="date" value={baslangic} onChange={(e) => setBaslangic(e.target.value)} /></Alan>
          <Alan etiket="Bitiş"><Input type="date" value={bitis} onChange={(e) => setBitis(e.target.value)} /></Alan>
          {kayit && (
            <label className="col-span-2 flex items-center gap-2 text-xs"><Checkbox checked={aktif} onCheckedChange={(v) => setAktif(v === true)} /> Aktif (pasif ilişki özet ve fatura takibinden çıkar)</label>
          )}
        </div>
        <DialogFooter><Button variant="outline" onClick={kapat}>Vazgeç</Button><Button onClick={() => void kaydet()}>Kaydet</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function YerPenceresi({ il, yer, kapat, yenile }: { il: TaseronFirmaSatiri; yer: TaseronFirmaSatiri["yerler"][number] | null; kapat: () => void; yenile: () => Promise<void> }) {
  const [ad, setAd] = useState(yer?.ad ?? "");
  const [grup, setGrup] = useState(yer?.grup ?? "A");
  const [lok, setLok] = useState<string | null>(yer?.lokasyonId ? String(yer.lokasyonId) : null);
  const [lokasyonlar, setLokasyonlar] = useState<{ deger: string; etiket: string }[]>([]);
  useEffect(() => { void window.api["kayit:liste"]("lokasyon", { firma_id: il.firmaId }, ["ad"]).then((l) => setLokasyonlar(l.map((x) => ({ deger: String(x.id), etiket: x.ad })))).catch(() => undefined); }, [il.firmaId]);
  const kaydet = async () => {
    try {
      const v = { ad: ad.trim(), grup: grup.trim() || "A", lokasyon_id: lok ? Number(lok) : null };
      if (yer) await window.api["kayit:guncelle"]("taseron_yer", yer.id, v);
      else await window.api["kayit:ekle"]("taseron_yer", { ...v, iliski_id: il.iliskiId });
      await yenile();
      kapat();
    } catch (e) { toast.error(hataMesaji(e)); }
  };
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>{yer ? "Çalışma yerini düzenle" : "Çalışma yeri ekle"}</DialogTitle><DialogDescription>Puantajdaki "çalıştığı firma/şube" adıyla aynı yazılırsa dosya yüklerken otomatik eşleşir.</DialogDescription></DialogHeader>
        <div className="grid gap-3">
          <Alan etiket="Yer adı"><Input value={ad} onChange={(e) => setAd(e.target.value)} /></Alan>
          <Alan etiket="Fiyat grubu (sözleşmedeki birim fiyat grubu)"><Input value={grup} onChange={(e) => setGrup(e.target.value)} /></Alan>
          <Alan etiket="Lokasyon (maliyet raporları için, isteğe bağlı)"><Secim deger={lok} degisti={setLok} secenekler={lokasyonlar} bos="— bağlama —" /></Alan>
        </div>
        <DialogFooter><Button variant="outline" onClick={kapat}>Vazgeç</Button><Button onClick={() => void kaydet()}>Kaydet</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PersonelPenceresi({ il, kapat }: { il: TaseronFirmaSatiri; kapat: () => void }) {
  const [liste, setListe] = useState<TaseronPersonel[]>([]);
  const [duzen, setDuzen] = useState<Partial<TaseronPersonel> | null>(null);
  const yukle = useCallback(async () => setListe(await window.api["kayit:liste"]("taseron_personel", { taseron_firma_id: il.taseronFirmaId }, ["ad_soyad"])), [il.taseronFirmaId]);
  useEffect(() => { void yukle(); }, [yukle]);
  const kaydet = async () => {
    if (!duzen) return;
    try {
      await window.api["taseron:personelKaydet"]({
        id: duzen.id, taseronFirmaId: il.taseronFirmaId, adSoyad: duzen.ad_soyad ?? "", tc: duzen.tc, iseGiris: duzen.ise_giris, cikis: duzen.cikis, aktif: duzen.aktif !== 0, aciklama: duzen.aciklama,
      });
      setDuzen(null);
      await yukle();
    } catch (e) { toast.error(hataMesaji(e)); }
  };
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader><DialogTitle>{il.taseron} — personel</DialogTitle><DialogDescription>Puantaj yüklenirken kişiler otomatik açılır; TC'yi buradan girerseniz SGK listesiyle kesin eşleşir.</DialogDescription></DialogHeader>
        {duzen ? (
          <div className="grid grid-cols-2 gap-3">
            <Alan etiket="Ad soyad" className="col-span-2"><Input value={duzen.ad_soyad ?? ""} onChange={(e) => setDuzen({ ...duzen, ad_soyad: e.target.value })} /></Alan>
            <Alan etiket="TC kimlik no"><Input value={duzen.tc ?? ""} maxLength={11} onChange={(e) => setDuzen({ ...duzen, tc: e.target.value })} /></Alan>
            <Alan etiket="Durum"><Secim deger={duzen.aktif === 0 ? "0" : "1"} degisti={(v) => setDuzen({ ...duzen, aktif: v === "0" ? 0 : 1 })} secenekler={[{ deger: "1", etiket: "Aktif" }, { deger: "0", etiket: "Ayrıldı" }]} /></Alan>
            <Alan etiket="İşe giriş"><Input type="date" value={duzen.ise_giris ?? ""} onChange={(e) => setDuzen({ ...duzen, ise_giris: e.target.value || null })} /></Alan>
            <Alan etiket="Çıkış"><Input type="date" value={duzen.cikis ?? ""} onChange={(e) => setDuzen({ ...duzen, cikis: e.target.value || null })} /></Alan>
            <div className="col-span-2 flex justify-end gap-2"><Button variant="outline" onClick={() => setDuzen(null)}>Vazgeç</Button><Button onClick={() => void kaydet()}>Kaydet</Button></div>
          </div>
        ) : (
          <div className="max-h-96 overflow-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-muted/60 text-left text-[11px] text-muted-foreground"><tr><th className="px-3 py-1.5">Ad soyad</th><th>TC</th><th>İşe giriş</th><th>Durum</th><th /></tr></thead>
              <tbody>
                {liste.map((p) => (
                  <tr key={p.id} className="border-t">
                    <td className="px-3 py-1.5">{p.ad_soyad}</td><td className="tabular">{p.tc ?? "—"}</td><td>{tarihGoster(p.ise_giris)}</td>
                    <td>{p.aktif ? <Rozet ton="yesil">Aktif</Rozet> : <Rozet>Ayrıldı</Rozet>}</td>
                    <td className="pr-2 text-right"><Button size="icon" variant="ghost" className="size-7" onClick={() => setDuzen(p)}><Pencil className="size-3.5" /></Button></td>
                  </tr>
                ))}
                {liste.length === 0 && <tr><td colSpan={5} className="p-4 text-center text-xs text-muted-foreground">Henüz personel yok — puantaj dosyası yükleyince oluşur.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
        {!duzen && <DialogFooter><Button variant="outline" onClick={() => setDuzen({ aktif: 1 })}><Plus className="size-3.5" /> Personel ekle</Button></DialogFooter>}
      </DialogContent>
    </Dialog>
  );
}

export function Taseronlar({ ozet, firmaId, yenile }: { ozet: TaseronOzeti; firmaId: number; yenile: () => Promise<void> }) {
  const saltOkunur = useSaltOkunur();
  const [taseronModal, setTaseronModal] = useState<{ kayit: TaseronFirmaSatiri | null } | null>(null);
  const [yerModal, setYerModal] = useState<{ il: TaseronFirmaSatiri; yer: TaseronFirmaSatiri["yerler"][number] | null } | null>(null);
  const [personelIl, setPersonelIl] = useState<TaseronFirmaSatiri | null>(null);
  const [sil, setSil] = useState<{ tablo: "taseron_iliski" | "taseron_yer"; id: number; ad: string } | null>(null);

  const silOnay = async () => {
    if (!sil) return;
    try {
      await window.api["kayit:sil"](sil.tablo, sil.id);
      toast.success("Silindi");
      await yenile();
    } catch (e) { toast.error(hataMesaji(e)); }
  };
  const ayniHizmet = (i: TaseronFirmaSatiri) => ozet.iliskiler.filter((x) => x.aktif && x.hizmet === i.hizmet && x.iliskiId !== i.iliskiId).length;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <Bilgi>Eş çalışma: aynı hizmette ikinci bir taşeron çalışıyorsa onu da buradan ekleyin; puantaj, fatura ve SGK her taşeron için ayrı tutulur.</Bilgi>
        <Button size="sm" disabled={saltOkunur} onClick={() => setTaseronModal({ kayit: null })}><Plus className="size-3.5" /> Taşeron ekle</Button>
      </div>
      {ozet.iliskiler.length === 0 && <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">Bu firmada taşeron tanımlı değil.</div>}
      <div className="grid gap-3 lg:grid-cols-2">
        {ozet.iliskiler.map((i) => (
          <div key={i.iliskiId} className="rounded-lg border bg-card p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-semibold">{i.taseron}</div>
                <div className="text-xs text-muted-foreground">{i.hizmet || "Hizmet belirtilmemiş"}{i.vergiNo ? ` · VN ${i.vergiNo}` : ""}</div>
              </div>
              <div className="flex items-center gap-1">
                {!i.aktif && <Rozet>Pasif</Rozet>}
                {ayniHizmet(i) > 0 && <Rozet ton="uyari">Eş çalışma</Rozet>}
                <Button size="icon" variant="ghost" className="size-7" disabled={saltOkunur} onClick={() => setTaseronModal({ kayit: i })}><Pencil className="size-3.5" /></Button>
                <Button size="icon" variant="ghost" className="size-7" disabled={saltOkunur} onClick={() => setSil({ tablo: "taseron_iliski", id: i.iliskiId, ad: i.taseron })}><Trash2 className="size-3.5" /></Button>
              </div>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
              <div><div className="text-muted-foreground">Dönem</div>{tarihGoster(i.baslangic) || "—"} – {tarihGoster(i.bitis) || "süresiz"}</div>
              <div><div className="text-muted-foreground">Fiyat sürümü</div>{i.aktifSurum ? `${tarihGoster(i.aktifSurum)} (${i.surumSayisi})` : <span className="text-red-600">tanımsız</span>}</div>
              <div><div className="text-muted-foreground">Puantajlı kişi</div>{i.personelSayisi}</div>
            </div>
            <div className="mt-3">
              <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
                <span>Çalışma yerleri</span>
                <button className="text-primary hover:underline disabled:opacity-50" disabled={saltOkunur} onClick={() => setYerModal({ il: i, yer: null })}>+ yer ekle</button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {i.yerler.length === 0 && <span className="text-xs text-muted-foreground">Puantaj yüklenince yerler otomatik açılır.</span>}
                {i.yerler.map((y) => (
                  <span key={y.id} className="group inline-flex items-center gap-1 rounded-md border bg-muted/40 px-2 py-0.5 text-xs">
                    {y.ad} <b className="text-primary">{y.grup}</b>
                    <button className="opacity-50 hover:opacity-100" onClick={() => setYerModal({ il: i, yer: y })}><Pencil className="size-3" /></button>
                    <button className="opacity-50 hover:opacity-100" onClick={() => setSil({ tablo: "taseron_yer", id: y.id, ad: y.ad })}><Trash2 className="size-3" /></button>
                  </span>
                ))}
              </div>
            </div>
            <div className="mt-3"><Button size="sm" variant="outline" onClick={() => setPersonelIl(i)}><Users className="size-3.5" /> Personel</Button></div>
          </div>
        ))}
      </div>
      {taseronModal && <TaseronPenceresi firmaId={firmaId} kayit={taseronModal.kayit} kapat={() => setTaseronModal(null)} yenile={yenile} />}
      {yerModal && <YerPenceresi il={yerModal.il} yer={yerModal.yer} kapat={() => setYerModal(null)} yenile={yenile} />}
      {personelIl && <PersonelPenceresi il={personelIl} kapat={() => setPersonelIl(null)} />}
      <Onay acik={!!sil} kapat={() => setSil(null)} baslik="Silinsin mi?" onayMetni="Sil"
        aciklama={sil?.tablo === "taseron_iliski" ? `"${sil?.ad}" ilişkisi ile puantaj, fatura ve fiyat sürümleri silinir. Geri alınamaz.` : `"${sil?.ad}" yeri silinir; puantaj satırları yersiz kalır.`} onayla={silOnay} />
    </div>
  );
}

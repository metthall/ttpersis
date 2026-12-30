/** İkramiye ve Merkez – Depo prim çalışmaları: çalışma listesi, kişiler, tutarlar, bordroya öneri. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Building2, Gift, Plus } from "lucide-react";
import { toast } from "sonner";
import type { ColDef } from "ag-grid-community";
import { PRIM_CALISMA_KALEMI, PRIM_CALISMA_YONTEMI, type PrimCalismaGirdisi, type PrimCalismaKisisi, type PrimCalismaOzeti, type PrimCalismasi, type PrimCalismaTuru, type PrimCalismaYontemi } from "@bordro/db/prim-calisma";
import { YANHAK_BIRIMLERI } from "@bordro/db/yan-hak-kayit";
import type { LokasyonBirim } from "@bordro/db/tipler";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { VeriTablosu } from "@/components/VeriTablosu";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { islemIzni } from "@/lib/alan-izin";
import { hataMesaji } from "@/lib/bicim";
import { kurustanMetin, metindenKurus } from "@/lib/dogrulama";
import { AY_ADI } from "@/lib/donem";
import { SAYI_KOLONU } from "@/lib/grid";
import { useVeriTazele } from "@/lib/tazele";
import { cn } from "@/lib/utils";
import { useCalisma } from "../../calisma";
import { useSaltOkunur } from "../../uygulama";
import { BilgiSeridi, DurumRozeti, type RozetTon } from "../yanhaklar/YanHaklarOrtak";
import { Bos, Kart } from "./ortak";

export const CALISMA_BASLIGI: Record<PrimCalismaTuru, string> = { IKRAMIYE: "İkramiye Çalışmaları", MERKEZ_DEPO: "Merkez – Depo Prim Çalışmaları" };
const ONERI: Record<NonNullable<PrimCalismaKisisi["oneri"]>, [string, RozetTon]> = { onerildi: ["Onay bekliyor", "uyari"], onaylandi: ["Bordroda", "yesil"], reddedildi: ["Reddedildi", "tehlike"], geri_alindi: ["Geri alındı", "notr"] };
const kural = (c: PrimCalismaGirdisi) => (c.yontem === "SABIT" ? `Kişi başı ${kurustanMetin(c.sabitKurus)} ₺` : c.yontem === "MAAS" ? `Net ücretin %${c.maasYuzde}'i` : PRIM_CALISMA_YONTEMI.ELLE);

function CalismaFormu({ tur, ilk, kapat, bitti }: { tur: PrimCalismaTuru; ilk: PrimCalismaOzeti | null; kapat: () => void; bitti: (id: number) => unknown }) {
  const [d, setD] = useState(() => { const t = new Date(); return { ad: ilk?.ad ?? "", donem: ilk ? `${ilk.yil}-${String(ilk.ay).padStart(2, "0")}` : `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}`, yontem: ilk?.yontem ?? ("SABIT" as PrimCalismaYontemi), sabit: kurustanMetin(ilk?.sabitKurus), yuzde: String(ilk?.maasYuzde ?? 100), aciklama: ilk?.aciklama ?? "" }; });
  const [mesgul, setMesgul] = useState(false);
  const kaydet = async () => {
    setMesgul(true);
    try {
      const [yil, ay] = d.donem.split("-").map(Number) as [number, number];
      const id = await window.api["prim:calismaKaydet"](ilk?.id ?? null, { tur, ad: d.ad, yil, ay, yontem: d.yontem, sabitKurus: d.yontem === "SABIT" ? metindenKurus(d.sabit) : null, maasYuzde: d.yontem === "MAAS" ? Number(d.yuzde) : null, aciklama: d.aciklama || null });
      toast.success("Kaydedildi"); kapat(); await bitti(id);
    } catch (e) { toast.error(hataMesaji(e)); } finally { setMesgul(false); }
  };
  const alan = (id: string, etiket: string, ic: React.ReactNode) => <div className="space-y-1"><Label htmlFor={id} className="text-xs">{etiket}</Label>{ic}</div>;
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}><DialogContent className="sm:max-w-lg">
      <DialogHeader><DialogTitle>{ilk ? "Çalışmayı düzenle" : "Yeni çalışma"}</DialogTitle><DialogDescription>Tutarlar nettir; bordroda {PRIM_CALISMA_KALEMI[tur]} kalemine önerilir.</DialogDescription></DialogHeader>
      <form id="pc-form" className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void kaydet(); }}>
        {alan("pc-ad", "Ad *", <Input id="pc-ad" required className="h-8" value={d.ad} onChange={(e) => setD({ ...d, ad: e.target.value })} />)}
        {alan("pc-donem", "Bordro ayı *", <Input id="pc-donem" required type="month" className="h-8" value={d.donem} onChange={(e) => setD({ ...d, donem: e.target.value })} />)}
        {alan("pc-yontem", "Tutar nasıl belirlenecek?", <Secim id="pc-yontem" deger={d.yontem} degisti={(y) => y && setD({ ...d, yontem: y as PrimCalismaYontemi })} secenekler={Object.entries(PRIM_CALISMA_YONTEMI).map(([deger, etiket]) => ({ deger, etiket }))} />)}
        {d.yontem === "SABIT" && alan("pc-sabit", "Kişi başı net tutar (₺) *", <Input id="pc-sabit" required inputMode="decimal" className="h-8" value={d.sabit} onChange={(e) => setD({ ...d, sabit: e.target.value })} />)}
        {d.yontem === "MAAS" && alan("pc-yuzde", "Net ücretin yüzdesi *", <Input id="pc-yuzde" required type="number" min={1} max={1000} className="h-8" value={d.yuzde} onChange={(e) => setD({ ...d, yuzde: e.target.value })} />)}
        <div className="sm:col-span-2">{alan("pc-aciklama", "Açıklama", <Input id="pc-aciklama" className="h-8" value={d.aciklama} onChange={(e) => setD({ ...d, aciklama: e.target.value })} />)}</div>
      </form>
      <DialogFooter><Button size="sm" variant="outline" onClick={kapat}>Vazgeç</Button><Button size="sm" type="submit" form="pc-form" disabled={mesgul}>Kaydet</Button></DialogFooter>
    </DialogContent></Dialog>
  );
}

function KisiEkle({ c, kapat, bitti }: { c: PrimCalismasi; kapat: () => void; bitti: () => unknown }) {
  const { firmalar, firma } = useCalisma();
  const [firmaId, setFirmaId] = useState<string | null>(firma ? String(firma.id) : null), [birim, setBirim] = useState<string | null>(null), [kidem, setKidem] = useState("0");
  const ekle = async () => { try { const n = await window.api["prim:calismaKisiEkle"](c.id, { firmaId: firmaId ? Number(firmaId) : null, birim: birim as LokasyonBirim | null, kidemAy: Number(kidem) || 0 }); toast.success(n ? `${n} kişi eklendi` : "Eklenecek yeni kişi yok"); kapat(); await bitti(); } catch (e) { toast.error(hataMesaji(e)); } };
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}><DialogContent className="sm:max-w-md">
      <DialogHeader><DialogTitle>Kişileri ekle</DialogTitle><DialogDescription>{AY_ADI[c.ay - 1]} {c.yil} içinde çalışan ve şarta uyanlar eklenir; listedekiler değişmez.{c.tur === "MERKEZ_DEPO" && " Yalnız merkez ve depo lokasyonları."}</DialogDescription></DialogHeader>
      <div className="grid gap-3">
        <div className="space-y-1"><Label htmlFor="ke-firma" className="text-xs">Firma</Label><Secim id="ke-firma" deger={firmaId} degisti={setFirmaId} bos="Tüm firmalar" secenekler={firmalar.map((f) => ({ deger: String(f.id), etiket: `${f.kod} · ${f.unvan}` }))} /></div>
        <div className="space-y-1"><Label htmlFor="ke-birim" className="text-xs">Birim</Label><Secim id="ke-birim" deger={birim} degisti={setBirim} bos="Tüm birimler" secenekler={[...YANHAK_BIRIMLERI]} /></div>
        <div className="space-y-1"><Label htmlFor="ke-kidem" className="text-xs">En az kıdem (ay sonuna göre, ay)</Label><Input id="ke-kidem" type="number" min={0} max={600} className="h-8" value={kidem} onChange={(e) => setKidem(e.target.value)} /></div>
      </div>
      <DialogFooter><Button size="sm" variant="outline" onClick={kapat}>Vazgeç</Button><Button size="sm" onClick={() => void ekle()}>Ekle</Button></DialogFooter>
    </DialogContent></Dialog>
  );
}

export function PrimCalismalari({ tur, geri }: { tur: PrimCalismaTuru; geri: () => void }) {
  const salt = useSaltOkunur(), yaz = !salt && islemIzni("prim.yaz"), gonderir = !salt && islemIzni("prim.gonder");
  const [liste, setListe] = useState<PrimCalismaOzeti[] | null>(null), [id, setId] = useState<number | null>(null), [c, setC] = useState<PrimCalismasi | null>(null);
  const [secili, setSecili] = useState<number[]>([]), [form, setForm] = useState<PrimCalismaOzeti | "yeni" | null>(null), [ekle, setEkle] = useState(false), [onay, setOnay] = useState<"sil" | "gonder" | "geri" | "cikar" | null>(null);
  const yukle = useCallback(async () => {
    try {
      const l = await window.api["prim:calismaListe"](tur), hedef = l.some((x) => x.id === id) ? id : l[0]?.id ?? null;
      setListe(l); setId(hedef); setC(hedef === null ? null : await window.api["prim:calismaGetir"](hedef));
    } catch (e) { toast.error(hataMesaji(e)); }
  }, [tur, id]);
  useEffect(() => { void yukle(); }, [yukle]);
  useEffect(() => setSecili([]), [id]);
  useVeriTazele(yukle);

  const calistir = async (is: () => Promise<string>) => { try { toast.success(await is(), { duration: 9000 }); } catch (e) { toast.error(hataMesaji(e), { duration: 12_000 }); } await yukle(); };
  const kisiYaz = (idler: number[], d: { performans?: number; elleKurus?: number | null; notu?: string | null }) => { if (c) void calistir(async () => { await window.api["prim:calismaKisiYaz"](c.id, idler, d); return "Kaydedildi"; }); };
  const kolonlar = useMemo((): ColDef<PrimCalismaKisisi>[] => [
    { field: "ad", headerName: "Personel", width: 170, pinned: "left" }, { field: "sicilNo", headerName: "Sicil", width: 90 }, { field: "firmaKod", headerName: "Firma", width: 90 }, { field: "birim", headerName: "Birim", width: 100 }, { field: "lokasyon", headerName: "Lokasyon", width: 160 }, { field: "gorev", headerName: "Görev", width: 140 },
    { field: "ucretKurus", headerName: "Net ücret", width: 110, ...SAYI_KOLONU, valueFormatter: (p) => (p.value == null ? "brüt / günlük" : kurustanMetin(p.value)) },
    { field: "performans", headerName: "Performans %", width: 115, ...SAYI_KOLONU, editable: yaz, cellEditor: "agNumberCellEditor", cellEditorParams: { min: 0, max: 300, precision: 0 }, valueSetter: (p) => { if (p.newValue != null && p.newValue !== p.oldValue) kisiYaz([p.data.personelId], { performans: Number(p.newValue) }); return false; } },
    { field: "elleKurus", headerName: "Elle tutar", width: 110, ...SAYI_KOLONU, editable: yaz, cellEditor: "agTextCellEditor", valueFormatter: (p) => kurustanMetin(p.value), cellEditorParams: (p: { value: number | null }) => ({ value: kurustanMetin(p.value) }),
      valueSetter: (p) => { try { const m = String(p.newValue ?? "").trim(), k = m ? metindenKurus(m) : null; if (k !== p.data.elleKurus) kisiYaz([p.data.personelId], { elleKurus: k }); } catch (e) { toast.error(hataMesaji(e)); } return false; } },
    { field: "tutarKurus", headerName: "Net tutar", width: 115, pinned: "right", ...SAYI_KOLONU, valueFormatter: (p) => (p.value == null ? "elle yazın" : kurustanMetin(p.value)), cellClassRules: { "text-destructive": (p) => p.value == null } },
    { field: "oneri", headerName: "Bordro", width: 130, pinned: "right", cellRenderer: (p: { value: PrimCalismaKisisi["oneri"] }) => (p.value ? <DurumRozeti ton={ONERI[p.value][1]}>{ONERI[p.value][0]}</DurumRozeti> : null) },
    { field: "notu", headerName: "Not", minWidth: 160, flex: 1, editable: yaz, valueSetter: (p) => { if ((p.newValue || null) !== p.data.notu) kisiYaz([p.data.personelId], { notu: p.newValue || null }); return false; } },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [yaz, c?.id]);
  const onayla = () => { if (!c || !onay) return; return calistir(async () => {
    if (onay === "sil") { await window.api["prim:calismaSil"](c.id); return "Çalışma silindi"; }
    if (onay === "cikar") return `${await window.api["prim:calismaKisiCikar"](c.id, secili)} kişi çıkarıldı`;
    if (onay === "geri") return `${await window.api["prim:calismaGeriCek"](c.id)} öneri geri çekildi`;
    const r = await window.api["prim:calismaGonder"](c.id);
    return `${r.onerilen} kişinin tutarı bordroya önerildi${r.degismeyen ? `, ${r.degismeyen} kişinin tutarı değişmedi` : ""}. Aylık Bordro ekranında onay bekliyor.`;
  }); };
  const Ikon = tur === "IKRAMIYE" ? Gift : Building2;
  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-5">
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="outline" onClick={geri}><ArrowLeft /> Prim / İkramiye</Button>
        <h1 className="flex items-center gap-2 text-lg font-semibold"><Ikon className="size-5 text-primary" /> {CALISMA_BASLIGI[tur]}</h1>
        {yaz && <Button size="sm" className="ml-auto" onClick={() => setForm("yeni")}><Plus className="size-3.5" /> Yeni çalışma</Button>}
      </div>
      {liste && !liste.length && <Kart><Bos>Henüz çalışma yok. "Yeni çalışma" ile ayı ve tutar yöntemini seçin, sonra kişileri ekleyin.</Bos></Kart>}
      {!!liste?.length && (
        <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[16rem_1fr]">
          <nav aria-label="Çalışmalar" className="flex gap-2 overflow-auto lg:flex-col">
            {liste.map((x) => (
              <button key={x.id} type="button" aria-current={x.id === id} onClick={() => setId(x.id)} className={cn("min-w-48 rounded-lg border bg-card p-3 text-left text-xs hover:border-primary/40", x.id === id && "border-primary bg-accent/40")}>
                <div className="flex items-start justify-between gap-2"><b className="text-sm">{x.ad}</b><DurumRozeti ton={x.durum === "TASLAK" ? "uyari" : "bilgi"}>{x.durum === "TASLAK" ? "Taslak" : "Gönderildi"}</DurumRozeti></div>
                <div className="mt-1 text-muted-foreground">{AY_ADI[x.ay - 1]} {x.yil} · {x.kisiSayisi} kişi</div><div className="tabular font-medium">{kurustanMetin(x.toplamKurus)} ₺</div>
              </button>
            ))}
          </nav>
          {c && c.id === id && (
            <div className="flex min-h-0 flex-col gap-3">
              <BilgiSeridi><b>{kural(c)}</b> × performans. Elle yazılan tutar her zaman geçerlidir. Toplam <b>{kurustanMetin(c.toplamKurus)} ₺ net</b>, {c.oneri.bekleyen} onay bekliyor, {c.oneri.onayli} bordroda{c.oneri.reddedilen ? `, ${c.oneri.reddedilen} reddedildi ya da geri alındı` : ""}.{c.eksikSayisi ? ` ${c.eksikSayisi} kişinin ücreti brüt ya da günlük: tutarını elle yazın.` : ""}{c.aciklama ? ` ${c.aciklama}` : ""}</BilgiSeridi>
              <VeriTablosu<PrimCalismaKisisi> baslik={c.ad} sinif="min-h-0 flex-1" rowData={c.kisiler} columnDefs={kolonlar} getRowId={(p) => String(p.data.personelId)} defaultColDef={{ sortable: true, filter: true, resizable: true }}
                rowSelection={{ mode: "multiRow", checkboxes: true, headerCheckbox: true, selectAll: "filtered", enableClickSelection: false }} onSelectionChanged={(e) => setSecili(e.api.getSelectedRows().map((k) => k.personelId))} overlayNoRowsTemplate="Kişi yok. Kişileri ekle ile başlayın."
                araclar={<>
                  {yaz && <><Button size="sm" variant="outline" className="h-7" onClick={() => setEkle(true)}>Kişileri ekle</Button>{c.yontem === "MAAS" && <Button size="sm" variant="outline" className="h-7" disabled={!c.kisiSayisi} onClick={() => void calistir(async () => { const n = await window.api["prim:calismaUcretYenile"](c.id); return n ? `${n} kişinin ücreti yenilendi` : "Ücretler güncel"; })}>Ücretleri yenile</Button>}<Button size="sm" variant="outline" className="h-7" disabled={!secili.length} onClick={() => setOnay("cikar")}>Çıkar</Button><Button size="sm" variant="ghost" className="h-7" onClick={() => setForm(c)}>Düzenle</Button><Button size="sm" variant="ghost" className="h-7" onClick={() => setOnay("sil")}>Sil</Button></>}
                  {gonderir && !!c.oneri.bekleyen && <Button size="sm" variant="outline" className="h-7" onClick={() => setOnay("geri")}>Öneriyi geri çek</Button>}
                  {gonderir && (c.durum === "TASLAK" || !!c.oneri.reddedilen) && <Button size="sm" className="h-7" disabled={!c.kisiSayisi} onClick={() => setOnay("gonder")}>Bordroya öner</Button>}
                </>} />
            </div>
          )}
        </div>
      )}
      {form && <CalismaFormu tur={tur} ilk={form === "yeni" ? null : form} kapat={() => setForm(null)} bitti={async (yeni) => { if (yeni === id) await yukle(); else setId(yeni); }} />}
      {ekle && c && <KisiEkle c={c} kapat={() => setEkle(false)} bitti={yukle} />}
      <Onay acik={!!onay} kapat={() => setOnay(null)} onayla={onayla} onayMetni={onay === "sil" ? "Sil" : onay === "cikar" ? "Çıkar" : "Onayla"}
        baslik={onay === "sil" ? "Çalışma silinsin mi?" : onay === "cikar" ? `${secili.length} kişi listeden çıkarılsın mı?` : onay === "geri" ? "Bekleyen öneri geri çekilsin mi?" : "Bordroya önerilsin mi?"}
        aciklama={onay === "gonder" && c ? `${c.kisiSayisi} kişi, toplam net ${kurustanMetin(c.toplamKurus)} ₺. Bordro, Aylık Bordro ekranında onaylanana kadar değişmez.` : onay === "geri" ? "Bordroda onaylanmış tutarlara dokunulmaz." : "Yapılan işlem denetim izine yazılır."} />
    </div>
  );
}

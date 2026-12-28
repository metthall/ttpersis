/** SGK hizmet listesi ↔ puantaj: kişi bazında prim günü karşılaştırması (Belge 01/02 ayrı PDF'lerden okunur). */
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ColDef } from "ag-grid-community";
import { toast } from "sonner";
import { FileUp } from "lucide-react";
import type { TaseronOzeti, TaseronSgkMutabakatSatiri, TaseronSgkMutabakati } from "../../../../shared/api";
import { LISTE_SUZGEC } from "@/components/TabloSuzgeci";
import { VeriTablosu } from "@/components/VeriTablosu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { ORTA_KOLON, SAYI_KOLONU } from "@/lib/grid";
import { useSaltOkunur } from "../../uygulama";
import { Bilgi, IliskiSecici, Kpi, Rozet, kurusTl, type Ton } from "./ortak";

const DURUM: Record<TaseronSgkMutabakatSatiri["durum"], { metin: string; ton: Ton }> = {
  UYUMLU: { metin: "Uyumlu", ton: "yesil" },
  SGK_FAZLA: { metin: "SGK günü fazla", ton: "uyari" },
  PUANTAJ_FAZLA: { metin: "Puantaj fazla — eksik bildirim?", ton: "tehlike" },
  SGK_YOK: { metin: "SGK listesinde yok", ton: "tehlike" },
  PUANTAJ_YOK: { metin: "Puantajda yok", ton: "uyari" },
  SIFIR_GUN: { metin: "0 gün", ton: "notr" },
};

export function SgkSekme({ ozet, iliskiId, iliskiSec, ay, ayDegisti }: { ozet: TaseronOzeti; iliskiId: number | null; iliskiSec: (id: number) => void; ay: string; ayDegisti: (a: string) => void }) {
  const saltOkunur = useSaltOkunur();
  const il = ozet.iliskiler.find((i) => i.iliskiId === iliskiId) ?? null;
  const [veri, setVeri] = useState<TaseronSgkMutabakati | null>(null);
  const [ara, setAra] = useState("");
  const yukle = useCallback(async () => {
    if (!iliskiId) return setVeri(null);
    setVeri(await window.api["taseron:sgkMutabakat"](iliskiId, ay));
  }, [iliskiId, ay]);
  useEffect(() => { void yukle().catch((e) => toast.error(hataMesaji(e))); }, [yukle]);

  const yukleDosya = async () => {
    if (!il) return;
    try {
      const sonuc = await window.api["taseron:sgkYukle"](il.taseronFirmaId);
      for (const s of sonuc) {
        if (s.hata) toast.error(`${s.dosya}: ${s.hata}`);
        else toast.success(`${s.dosya}: ${s.donem}${s.belgeCesidi ? ` · Belge ${s.belgeCesidi}` : ""} — ${s.satir} sigortalı`);
      }
      const d = sonuc.find((s) => s.donem);
      if (d?.donem) ayDegisti(d.donem);
      await yukle();
    } catch (e) { toast.error(hataMesaji(e)); }
  };

  const kolonlar = useMemo<ColDef<TaseronSgkMutabakatSatiri>[]>(() => [
    { headerName: "Kişi", field: "ad", width: 210 },
    { headerName: "TC", field: "tc", width: 120 },
    { headerName: "Puantaj günü", field: "puantajGun", width: 112, ...SAYI_KOLONU },
    { headerName: "SGK prim günü", field: "sgkPrimGun", width: 116, ...SAYI_KOLONU },
    { headerName: "Fark", field: "fark", width: 80, ...SAYI_KOLONU, cellClass: (p) => (p.value ? "font-semibold text-red-600" : "") },
    { headerName: "SGK ücreti", field: "sgkUcretKurus", width: 120, ...SAYI_KOLONU, valueFormatter: (p) => ((p.value as number) ? kurusTl(p.value as number) : "") },
    { headerName: "Belge", field: "belge", width: 80, ...ORTA_KOLON },
    { headerName: "Durum", field: "durum", width: 230, ...LISTE_SUZGEC, cellRenderer: (p: { data: TaseronSgkMutabakatSatiri }) => <Rozet ton={DURUM[p.data.durum].ton}>{DURUM[p.data.durum].metin}</Rozet> },
  ], []);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <IliskiSecici ozet={ozet} deger={iliskiId} degisti={iliskiSec} />
        <Input type="month" value={ay} onChange={(e) => e.target.value && ayDegisti(e.target.value)} className="h-8 w-40" />
        <Button size="sm" className="ml-auto" disabled={saltOkunur || !il} onClick={() => void yukleDosya()}><FileUp className="size-3.5" /> SGK hizmet listesi yükle (PDF)</Button>
      </div>
      <Bilgi>
        SGK "Sigortalı Hizmet Listesi" PDF'leri (Belge 01 ve 02 ayrı) okunur; aynı taşeron/dönem/belge çeşidi tekrar yüklenirse yerine geçer. Listede 0 günle kayıtlı kişiler
        (kaydı var, o ay çalışmamış) fark sayılmaz, yalnız sayılır. Kişiler TC ya da ada göre eşleşir.
      </Bilgi>
      {!il ? <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">Önce bir taşeron seçin.</div> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi etiket="Yüklü SGK listesi" deger={veri?.listeler.length ?? 0} alt={veri?.listeler.map((l) => `Belge ${l.belgeCesidi || "—"}: ${l.satir}`).join(" · ") || "yüklenmedi"} ton={veri && veri.listeler.length === 0 ? "uyari" : undefined} />
            <Kpi etiket="Uyumlu kişi" deger={veri?.ozet.uyumlu ?? 0} />
            <Kpi etiket="Farklı / eksik" deger={(veri?.ozet.fark ?? 0) + (veri?.ozet.puantajdaSgkYok ?? 0)} ton={veri && veri.ozet.fark + veri.ozet.puantajdaSgkYok > 0 ? "tehlike" : undefined} alt={`${veri?.ozet.puantajdaSgkYok ?? 0} kişi SGK listesinde yok`} />
            <Kpi etiket="0 günle kayıtlı" deger={veri?.ozet.sifirGun ?? 0} alt="bilgi" />
          </div>
          <div className="min-h-[320px] flex-1">
            <VeriTablosu<TaseronSgkMutabakatSatiri> baslik="Puantaj ↔ SGK prim günü" altBaslik={`${il.taseron} · ${ay}`} arama={ara} aramaDegisti={setAra} aramaGizle
              rowData={veri?.satirlar ?? []} columnDefs={kolonlar} />
          </div>
        </>
      )}
    </div>
  );
}

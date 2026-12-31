/** İkramiye / Merkez – Depo: kapsamla toplu veya arama ile tek tek kişi ekleme penceresi. */
import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { toast } from "sonner";
import type { PrimCalismaSecenekleri, PrimCalismasi } from "@bordro/db/prim-calisma";
import { YANHAK_BIRIMLERI } from "@bordro/db/yan-hak-kayit";
import type { LokasyonBirim } from "@bordro/db/tipler";
import { CokluSecim } from "@/components/CokluSecim";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { hataMesaji } from "@/lib/bicim";
import { AY_ADI } from "@/lib/donem";
import { useCalisma } from "../../../calisma";

export function KisiEkleModal({
  c,
  kapat,
  bitti,
}: {
  c: PrimCalismasi;
  kapat: () => void;
  bitti: () => unknown;
}) {
  const { firmalar, firma } = useCalisma();
  const [sekme, setSekme] = useState<"kapsam" | "tek">("kapsam");
  const [secenekler, setSecenekler] = useState<PrimCalismaSecenekleri | null>(null);
  const [secenekHatasi, setSecenekHatasi] = useState("");
  const [firmaId, setFirmaId] = useState<string | null>(firma ? String(firma.id) : null);
  const [birim, setBirim] = useState<string | null>(null);
  const [kidem, setKidem] = useState("0");
  const [lokasyonIdler, setLokasyonIdler] = useState<string[]>([]);
  const [gorevler, setGorevler] = useState<string[]>([]);
  const [kademeKodlari, setKademeKodlari] = useState<string[]>([]);
  const [sadeceAktif, setSadeceAktif] = useState(false);

  const [arama, setArama] = useState("");
  const [seciliKisiler, setSeciliKisiler] = useState<Set<number>>(new Set());
  const [mesgul, setMesgul] = useState(false);

  useEffect(() => {
    setSecenekHatasi("");
    window.api["prim:calismaSecenekler"](c.id)
      .then(setSecenekler)
      .catch((e) => {
        const m = hataMesaji(e);
        setSecenekHatasi(m);
        toast.error(m);
      });
  }, [c.id]);

  const eslesenSayisi = useMemo(() => {
    const l = secenekler?.personeller ?? [];
    const q = arama.trim().toLocaleLowerCase("tr");
    if (!q) return l.length;
    return l.filter((p) =>
      `${p.ad} ${p.sicilNo ?? ""} ${p.firmaKod} ${p.lokasyon ?? ""} ${p.gorev ?? ""}`.toLocaleLowerCase("tr").includes(q),
    ).length;
  }, [secenekler, arama]);

  const suzuluKisiler = useMemo(() => {
    const l = secenekler?.personeller ?? [];
    const q = arama.trim().toLocaleLowerCase("tr");
    if (!q) return l.slice(0, 200);
    return l.filter((p) =>
      `${p.ad} ${p.sicilNo ?? ""} ${p.firmaKod} ${p.lokasyon ?? ""} ${p.gorev ?? ""}`.toLocaleLowerCase("tr").includes(q),
    ).slice(0, 200);
  }, [secenekler, arama]);

  const secDegis = (id: number) => {
    setSeciliKisiler((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };

  const ekle = async () => {
    setMesgul(true);
    try {
      const n = sekme === "kapsam"
        ? await window.api["prim:calismaKisiEkle"](c.id, {
            firmaId: firmaId ? Number(firmaId) : null,
            birim: birim as LokasyonBirim | null,
            kidemAy: Number(kidem) || 0,
            ...(lokasyonIdler.length ? { lokasyonIdler: lokasyonIdler.map(Number) } : {}),
            ...(gorevler.length ? { gorevler } : {}),
            ...(kademeKodlari.length ? { kademeKodlari } : {}),
            sadeceAktif,
          })
        : await window.api["prim:calismaKisiEkle"](c.id, {
            firmaId: null,
            birim: null,
            kidemAy: 0,
            personelIdler: [...seciliKisiler],
          });
      toast.success(n ? `${n} kişi eklendi` : "Eklenecek yeni kişi yok");
      kapat();
      await bitti();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Kişileri ekle</DialogTitle>
          <DialogDescription>
            {AY_ADI[c.ay - 1]} {c.yil} içinde çalışan ve şarta uyanlar eklenir; listedekiler değişmez.
            {c.tur === "MERKEZ_DEPO" && " Yalnız merkez ve depo lokasyonları."}
          </DialogDescription>
        </DialogHeader>

        <Tabs value={sekme} onValueChange={(v) => setSekme(v as "kapsam" | "tek")}>
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="kapsam">Kapsamla toplu ekle</TabsTrigger>
            <TabsTrigger value="tek">Tek tek seç ({seciliKisiler.size})</TabsTrigger>
          </TabsList>

          <TabsContent value="kapsam" className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="ke-firma" className="text-xs">Firma</Label>
              <Secim id="ke-firma" deger={firmaId} degisti={setFirmaId} bos="Tüm firmalar" secenekler={firmalar.map((f) => ({ deger: String(f.id), etiket: `${f.kod} · ${f.unvan}` }))} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ke-birim" className="text-xs">Birim</Label>
              <Secim id="ke-birim" deger={birim} degisti={setBirim} bos="Tüm birimler" secenekler={[...YANHAK_BIRIMLERI]} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Lokasyon</Label>
              <CokluSecim
                className="w-full"
                deger={lokasyonIdler}
                degisti={setLokasyonIdler}
                bos="Tüm lokasyonlar"
                secenekler={(secenekler?.lokasyonlar ?? []).map((l) => ({ deger: String(l.id), etiket: l.ad }))}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Görev</Label>
              <CokluSecim
                className="w-full"
                deger={gorevler}
                degisti={setGorevler}
                bos="Tüm görevler"
                secenekler={secenekler?.gorevler ?? []}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Ücret kademesi</Label>
              <CokluSecim
                className="w-full"
                deger={kademeKodlari}
                degisti={setKademeKodlari}
                bos="Tüm kademeler"
                secenekler={(secenekler?.kademeler ?? []).map((k) => ({ deger: k.kod, etiket: `${k.kod} · ${k.ad}` }))}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ke-kidem" className="text-xs">En az kıdem (ay sonuna göre, ay)</Label>
              <Input id="ke-kidem" type="number" min={0} max={600} className="h-8" value={kidem} onChange={(e) => setKidem(e.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-xs sm:col-span-2">
              <input type="checkbox" className="size-4 accent-primary" checked={sadeceAktif} onChange={(e) => setSadeceAktif(e.target.checked)} />
              <span>Yalnız ay sonunda hâlâ aktif çalışanları ekle (ay içinde ayrılanları hariç tut)</span>
            </label>
          </TabsContent>

          <TabsContent value="tek" className="mt-3 space-y-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-2 left-2.5 size-4 text-muted-foreground" />
              <Input aria-label="Personel ara" className="h-8 pl-8" placeholder="Ad, sicil, firma, lokasyon veya görev ara…" value={arama} onChange={(e) => setArama(e.target.value)} />
            </div>
            {eslesenSayisi > 200 && (
              <p className="text-[11px] text-muted-foreground">İlk 200 kişi gösteriliyor (toplam {eslesenSayisi}); daraltmak için arama yapın.</p>
            )}
            <div className="max-h-72 overflow-auto rounded-md border">
              {secenekHatasi && <div className="p-4 text-center text-xs text-destructive">{secenekHatasi}</div>}
              {!secenekHatasi && !secenekler && <div className="p-4 text-center text-xs text-muted-foreground">Yükleniyor…</div>}
              {!secenekHatasi && secenekler && !suzuluKisiler.length && <div className="p-4 text-center text-xs text-muted-foreground">Eklenecek eşleşen personel yok.</div>}
              {suzuluKisiler.map((p) => (
                <label key={p.personelId} className="flex cursor-pointer items-center gap-2.5 border-b px-3 py-2 text-xs last:border-b-0 hover:bg-accent/50">
                  <input type="checkbox" className="size-4 accent-primary" checked={seciliKisiler.has(p.personelId)} onChange={() => secDegis(p.personelId)} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{p.ad} {p.sicilNo ? <span className="text-muted-foreground">({p.sicilNo})</span> : null}</div>
                    <div className="truncate text-muted-foreground">
                      {p.firmaKod} · {p.lokasyon ?? "—"} · {p.gorev ?? "—"}
                      {p.istenCikis ? ` · Çıkış: ${p.istenCikis}` : ""}
                    </div>
                  </div>
                </label>
              ))}
            </div>
          </TabsContent>
        </Tabs>

        <DialogFooter>
          <Button size="sm" variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button size="sm" disabled={mesgul || (sekme === "tek" && !seciliKisiler.size)} onClick={() => void ekle()}>
            {sekme === "tek" ? `${seciliKisiler.size} kişiyi ekle` : "Kapsamdakileri ekle"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

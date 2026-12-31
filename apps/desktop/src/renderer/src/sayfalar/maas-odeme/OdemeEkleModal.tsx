/**
 * Maaş Ödeme Listesi > Ödeme Ekle penceresi.
 * Kullanıcı ödeme tarihi, tutar kaynağı (Kök Maaş / Bordro Rakamı) ve ödeme kodu (335, 196, HUZ...) seçer.
 */
import { useState } from "react";
import { toast } from "sonner";
import { odemeSutunBasligi } from "@bordro/db/maas-odeme-saf";
import type { Firma, MaasOdemeKaynagi, OdemeKoduSatiri } from "../../../../shared/api";
import { islemIzni } from "@/lib/alan-izin";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { useSaltOkunur } from "../../uygulama";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function varsayilanOdemeTarihi(yil: number, ay: number): string {
  const bugun = new Date();
  if (bugun.getFullYear() === yil && bugun.getMonth() + 1 === ay) {
    return bugun.toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
  }
  const sonGun = new Date(Date.UTC(yil, ay, 0)).getUTCDate();
  return `${yil}-${String(ay).padStart(2, "0")}-${String(sonGun).padStart(2, "0")}`;
}

export function OdemeEkleModal({
  hedefler,
  yil,
  ay,
  odemeKodlari,
  sutunluFirmalar,
  bordroluFirmalar,
  kapat,
  eklendi,
}: {
  hedefler: readonly Firma[];
  yil: number;
  ay: number;
  odemeKodlari: readonly OdemeKoduSatiri[];
  sutunluFirmalar: ReadonlySet<number>;
  bordroluFirmalar: ReadonlySet<number>;
  kapat: () => void;
  eklendi: () => Promise<void>;
}) {
  const saltOkunur = useSaltOkunur();
  const yazabilir = !saltOkunur && islemIzni("finans.yaz") && islemIzni("bordro.oku");
  const aktifKodlar = odemeKodlari.filter((k) => k.aktif);
  const varsayilanKod = aktifKodlar.find((k) => k.varsayilan)?.kod ?? aktifKodlar[0]?.kod ?? "335";
  const hedefListe = (() => {
    const bordrolular = hedefler.filter((f) => bordroluFirmalar.has(f.id));
    return bordrolular.length > 0 ? bordrolular : hedefler;
  })();
  const ilkSutunMu = hedefListe.some((f) => !sutunluFirmalar.has(f.id));

  const [tarih, setTarih] = useState(() => varsayilanOdemeTarihi(yil, ay));
  const [kaynak, setKaynak] = useState<MaasOdemeKaynagi>(ilkSutunMu ? "KOK_MAAS" : "BORDRO_NET");
  const [odemeKodu, setOdemeKodu] = useState(varsayilanKod);
  const [aciklama, setAciklama] = useState("");
  const [mesgul, setMesgul] = useState(false);

  const baslikOnizleme = tarih ? odemeSutunBasligi(tarih) : "gg.aa.yy ödemesi";

  const ekle = async () => {
    if (!yazabilir) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tarih)) return void toast.error("Geçerli bir ödeme tarihi seçin");
    if (!odemeKodu) return void toast.error("Ödeme kodu seçin");
    setMesgul(true);
    let eklenenSayisi = 0;
    try {
      let toplamOtoBloke = 0;
      for (const f of hedefListe) {
        const s = await window.api["maasOdeme:sutunEkle"]({
          firmaId: f.id,
          yil,
          ay,
          odemeTarihi: tarih,
          odemeKodu,
          kaynak,
          aciklama: aciklama.trim() || null,
        });
        eklenenSayisi++;
        toplamOtoBloke += s.otomatikBlokeKisi;
      }
      const ek = toplamOtoBloke > 0 ? ` (${toplamOtoBloke} işten çıkan personel otomatik kısmi blokeli)` : "";
      toast.success(`"${baslikOnizleme}" sütunu eklendi${ek}`);
      kapat();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      if (eklenenSayisi > 0) await eklendi();
      setMesgul(false);
    }
  };

  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Ödeme Sütunu Ekle</DialogTitle>
          <DialogDescription>
            {hedefListe.length === 1 ? hedefListe[0]!.kod : `${hedefListe.length} firma`} · Sütun başlığı: <strong className="text-foreground">{baslikOnizleme}</strong>
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <div className="grid gap-1">
            <Label className="text-xs">Ödeme Tarihi *</Label>
            <Input className="h-8" type="date" value={tarih} disabled={!yazabilir} onChange={(e) => setTarih(e.target.value)} />
          </div>

          <div className="grid gap-1.5">
            <Label className="text-xs">Tutar Kaynağı *</Label>
            <div className="grid grid-cols-2 gap-2">
              {([
                ["KOK_MAAS", "Kök Maaş", "Ek ödemeler hariç net kök maaş tutarı"],
                ["BORDRO_NET", "Bordro Rakamı", "Önceki ödemeler düşülmüş kalan bordro neti"],
              ] as const).map(([kod, baslik, alt]) => (
                <button
                  key={kod}
                  type="button"
                  disabled={!yazabilir}
                  onClick={() => setKaynak(kod)}
                  className={cn(
                    "rounded-lg border p-2.5 text-left transition-colors",
                    kaynak === kod ? "border-primary bg-primary/5 ring-1 ring-primary/40" : "hover:bg-muted/50",
                  )}
                >
                  <div className="text-xs font-semibold">{baslik}</div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">{alt}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-1">
            <Label className="text-xs">Ödeme Kodu *</Label>
            <Secim
              deger={odemeKodu}
              degisti={(v) => setOdemeKodu(v ?? varsayilanKod)}
              secenekler={aktifKodlar.map((k) => ({ deger: k.kod, etiket: `${k.kod} — ${k.ad}` }))}
            />
            <span className="font-mono text-[11px] text-muted-foreground">
              Örnek işlem kodu: FNS-{odemeKodu || "335"}-1226-0001
            </span>
          </div>

          <div className="grid gap-1">
            <Label className="text-xs">Açıklama (isteğe bağlı)</Label>
            <Input className="h-8" placeholder="Örn. Ay sonu maaş ödemesi" value={aciklama} disabled={!yazabilir} onChange={(e) => setAciklama(e.target.value)} />
          </div>

          {ilkSutunMu && (
            <div className="rounded-md border border-amber-300 bg-amber-50/60 px-2.5 py-2 text-[11px] text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              İlk ödeme sütununda işten çıkmış personel (<strong>nakil hariç</strong>) varsayılan olarak <strong>Kısmi Blokeli</strong> gelir; ödemeleri sonraki sütuna devreder.
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={kapat}>İptal</Button>
          {yazabilir && (
            <Button size="sm" disabled={mesgul} onClick={() => void ekle()}>
              Ödeme Sütunu Ekle
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

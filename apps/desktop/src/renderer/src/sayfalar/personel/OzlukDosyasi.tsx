/**
 * Personel kartı "Özlük dosyası" sekmesi: imzalı/taranmış belgeler ve programın ürettiği belgeler (PDF, resim, Word).
 * Dosyalar veritabanında saklanır (yedek ve görüntüleyici kopyasına girer); açınca geçici kopya açılır.
 */
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { FileDown, FileText, Plus, Trash2 } from "lucide-react";
import { OZLUK_TURLERI, type OzlukBelgesi } from "../../../../shared/api";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { DosyadanAl } from "@/components/DosyadanAl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { useVeriTazele } from "@/lib/tazele";

const tarihTr = (t: string) => t.split("-").reverse().join(".");
const boyut = (b: number) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1).replace(".", ",")} MB` : `${Math.ceil(b / 1024)} KB`);
const bugun = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });

export function OzlukDosyasi({
  kisiId, kisiAdi, personelId, saltOkunur, acik,
}: {
  kisiId?: number; kisiAdi?: string; personelId?: number; saltOkunur: boolean; acik: boolean;
}) {
  const [liste, setListe] = useState<OzlukBelgesi[]>([]);
  const [tur, setTur] = useState<string>("SÖZLEŞME");
  const [tarih, setTarih] = useState(bugun);
  const [silinecek, setSilinecek] = useState<OzlukBelgesi | null>(null);
  const yukle = useCallback(async () => {
    if (kisiId) setListe(await window.api["kisi:ozlukListe"](kisiId));
    else if (personelId) setListe(await window.api["ozluk:liste"](personelId));
    else setListe([]);
  }, [kisiId, personelId]);
  useEffect(() => {
    if (acik) void yukle().catch((e) => toast.error(hataMesaji(e)));
  }, [acik, yukle]);
  useVeriTazele(() => (acik ? yukle() : undefined), { pencerede: true });
  const islem = async (fn: () => Promise<unknown>, basari?: (r: unknown) => string | null) => {
    try {
      const r = await fn();
      const m = basari?.(r);
      if (m) toast.success(m);
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  return (
    <div className="space-y-3 text-sm">
      {!saltOkunur && (
        <div className="flex items-center gap-2">
          <Secim className="w-48" deger={tur} degisti={(v) => v && setTur(v)} secenekler={[...OZLUK_TURLERI]} />
          <Input type="date" className="h-8 w-40" value={tarih} onChange={(e) => setTarih(e.target.value)} title="Belge tarihi" />
          <Button size="sm" type="button" onClick={() => void islem(
            () => (kisiId
              ? window.api["kisi:ozlukEkle"](kisiId, tur, tarih || bugun())
              : window.api["ozluk:ekle"](personelId!, tur, tarih || bugun())),
            (n) => (Number(n) ? `${n} belge eklendi` : null),
          )}><Plus /> Dosya ekle</Button>
          <DosyadanAl hedefler={["ozluk"]} kisi={kisiId && kisiAdi ? { id: kisiId, ad: kisiAdi } : undefined} />
          <span className="text-xs text-muted-foreground">PDF, resim veya Word; dosya başına en çok 25 MB.</span>
        </div>
      )}
      {liste.length === 0 ? (
        <p className="text-muted-foreground">Özlük dosyasında belge yok. Belgeler ekranında üretilen belgeler de buraya eklenebilir.</p>
      ) : (
        <table className="w-full text-xs">
          <thead className="text-muted-foreground">
            <tr className="border-b text-left"><th className="py-1">Tarih</th><th>Tür</th><th>Belge</th><th>Dosya</th><th className="text-right">Boyut</th><th /></tr>
          </thead>
          <tbody>
            {liste.map((b) => (
              <tr key={b.id} className="border-b last:border-0">
                <td className="py-1">{tarihTr(b.tarih)}</td>
                <td>{b.tur}</td>
                <td>{b.ad}</td>
                <td className="max-w-48 truncate text-muted-foreground" title={b.dosya_adi}>{b.dosya_adi}</td>
                <td className="tabular text-right">{boyut(b.boyut)}</td>
                <td className="w-28 text-right">
                  <Button size="icon" variant="ghost" className="size-7" type="button" title="Aç" onClick={() => void islem(() => window.api["ozluk:ac"](b.id))}><FileText /></Button>
                  <Button size="icon" variant="ghost" className="size-7" type="button" title="Farklı kaydet"
                    onClick={() => void islem(() => window.api["ozluk:disaAktar"](b.id), (r) => (r ? "Kaydedildi" : null))}><FileDown /></Button>
                  {!saltOkunur && (
                    <Button size="icon" variant="ghost" className="size-7" type="button" title="Sil" onClick={() => setSilinecek(b)}><Trash2 /></Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Onay acik={!!silinecek} kapat={() => setSilinecek(null)} baslik={`"${silinecek?.ad ?? ""}" silinsin mi?`}
        aciklama="Belge özlük dosyasından kalıcı olarak silinir."
        onayla={() => silinecek && void islem(() => window.api["ozluk:sil"](silinecek.id), () => "Belge silindi")} />
    </div>
  );
}

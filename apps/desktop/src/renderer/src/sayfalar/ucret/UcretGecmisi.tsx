/** Bir kişinin kayıtlı ücret değişiklikleri (personel kartının geçmişinden) ve bugünkü ücreti. Yalnız okur. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { UcretKisi } from "@bordro/db/ucret-zam";
import type { PersonelGecmisSatiri } from "../../../../shared/api";
import { Secim } from "@/components/Secim";
import { hataMesaji } from "@/lib/bicim";
import { useVeriTazele } from "@/lib/tazele";
import { useCalisma } from "../../calisma";
import { BilgiSeridi, DurumRozeti, FiltreCubugu, OrnekTablo } from "../yanhaklar/YanHaklarOrtak";
import { kurusOku, kurusTl } from "./ZamSekmesi";

const buAy = (): string => `${new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" }).slice(0, 7)}-01`;
const tarih = (t: string): string => t.slice(0, 10).split("-").reverse().join(".");

/** "28530,00 ₺ (NET / AYLIK)" → tutar ve biçim. Elle girilen kayıtta biçim yoksa null. */
const ayir = (s: string | null): { kurus: number; bicim: string } | null => { const m = /^([\d.,]+)\s*₺?\s*\((.+)\)$/.exec(s?.trim() ?? ""), k = m && kurusOku(m[1]!); return m && k ? { kurus: k, bicim: m[2]! } : null; };

export function UcretGecmisi() {
  const { firma } = useCalisma();
  const [kisiler, setKisiler] = useState<UcretKisi[] | null>(null);
  const [secili, setSecili] = useState<string | null>(null);
  const [gecmis, setGecmis] = useState<PersonelGecmisSatiri[] | null>(null);
  const yukle = useCallback(async () => {
    setKisiler((await window.api["ucret:personel"](buAy())).kisiler);
    if (secili) setGecmis((await window.api["personel:gecmis"](Number(secili))).filter((g) => g.tur === "ÜCRET"));
  }, [secili]);
  useEffect(() => { setGecmis(null); yukle().catch((e) => toast.error(hataMesaji(e))); }, [yukle]);
  useVeriTazele(yukle);
  const secenekler = useMemo(() => (kisiler ?? []).filter((k) => !firma || k.firmaId === firma.id).map((k) => ({ deger: String(k.personelId), etiket: `${k.ad} ${k.soyad} · ${k.firmaKod}${k.sicilNo ? ` · ${k.sicilNo}` : ""}` })), [kisiler, firma]);
  if (!kisiler) return <div className="p-4 text-sm text-muted-foreground">Yükleniyor…</div>;
  const k = kisiler.find((x) => String(x.personelId) === secili);
  return (
    <>
      <FiltreCubugu>
        <Secim className="w-96" aramali deger={secili} degisti={setSecili} yerTutucu="Personel seçin" secenekler={secenekler} />
        {k && <><DurumRozeti>{k.tahakkukSekli === "NET" ? "Net" : "Brüt"}, {k.ucretSekli === "GÜNLÜK" ? "günlük" : "aylık"}</DurumRozeti><DurumRozeti ton="yesil">Karttaki ücret: {kurusTl(k.ucretKurus)} ₺</DurumRozeti><span className="text-muted-foreground">{k.gorev ?? ""}</span></>}
      </FiltreCubugu>
      {k && gecmis && (
        <OrnekTablo baslik={`${k.ad} ${k.soyad}: ücret değişiklikleri`} basliklar={[{ ad: "Yürürlük" }, { ad: "Önce" }, { ad: "Sonra" }, { ad: "Artış", sag: true }, { ad: "Neden" }, { ad: "Yapan" }]}>
          {!gecmis.length && <tr><td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">Kayıtlı ücret değişikliği yok.</td></tr>}
          {gecmis.map((g) => {
            // Netten brüte ya da günlükten aylığa geçişte iki tutar karşılaştırılamaz: oran gösterilmez.
            const once = ayir(g.eski_deger), sonra = ayir(g.yeni_deger), artis = once && sonra && once.bicim === sonra.bicim ? (sonra.kurus / once.kurus - 1) * 100 : null;
            return (
              <tr key={g.id} className="hover:bg-accent/40">
                <td className="px-3 py-1.5 tabular">{tarih(g.tarih)}</td><td className="px-3 py-1.5 tabular text-muted-foreground">{g.eski_deger ?? "—"}</td><td className="px-3 py-1.5 font-medium tabular">{g.yeni_deger ?? (g.ucret_kurus ? kurusTl(g.ucret_kurus) : "—")}</td>
                <td className="px-3 py-1.5 text-right tabular">{artis === null ? "—" : `%${artis.toFixed(1).replace(".", ",")}`}</td><td className="px-3 py-1.5">{g.aciklama ?? "—"}</td><td className="px-3 py-1.5 text-muted-foreground">{g.kullanici}</td>
              </tr>
            );
          })}
        </OrnekTablo>
      )}
      <BilgiSeridi>Program kullanılmadan önceki değişiklikler, yalnız personel kartının Geçmiş bölümüne elle girildiyse görünür. Kilitli aylar geçmişe göre yeniden hesaplanmaz.</BilgiSeridi>
    </>
  );
}

/** Ücret kararları: taslağı aç, sil, onayla ve uygula; uygulanmış kararı geri al. Kartlardaki ücret yalnız buradaki onayla değişir. */
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ZAM_UYARILARI, type UcretKarari, type UcretKararDurumu, type UcretKararOzeti } from "@bordro/db/ucret-zam";
import { Onay } from "@/components/Onay";
import { Button } from "@/components/ui/button";
import { islemIzni } from "@/lib/alan-izin";
import { hataMesaji } from "@/lib/bicim";
import { useVeriTazele } from "@/lib/tazele";
import { cn } from "@/lib/utils";
import { useSaltOkunur } from "../../uygulama";
import { DurumRozeti, OrnekTablo, type RozetTon } from "../yanhaklar/YanHaklarOrtak";
import { kurusTl } from "./ZamSekmesi";

export const DURUM: Record<UcretKararDurumu, [ad: string, ton: RozetTon]> = { TASLAK: ["Taslak", "uyari"], UYGULANDI: ["Uygulandı", "yesil"], GERI_ALINDI: ["Geri alındı", "notr"] };
const tarih = (t: string): string => t.slice(0, 10).split("-").reverse().join(".");
type Islem = "uygula" | "geriAl" | "sil";

export function KararlarSekmesi({ duzenle }: { duzenle: (k: UcretKarari) => void }) {
  const saltOkunur = useSaltOkunur();
  const uygulayabilir = !saltOkunur && islemIzni("personel.yaz") && islemIzni("alan.ucret.degistir");
  const [liste, setListe] = useState<UcretKararOzeti[] | null>(null);
  const [acik, setAcik] = useState<UcretKarari | null>(null);
  const [onay, setOnay] = useState<{ islem: Islem; karar: UcretKararOzeti } | null>(null);
  const yukle = useCallback(async () => { setListe(await window.api["ucret:kararlar"]()); }, []);
  useEffect(() => { yukle().catch((e) => toast.error(hataMesaji(e))); }, [yukle]);
  useVeriTazele(yukle);

  const getir = async (id: number, sonra: (k: UcretKarari) => void) => { try { sonra(await window.api["ucret:karar"](id)); } catch (e) { toast.error(hataMesaji(e)); } };
  const calistir = async () => {
    if (!onay) return;
    const { islem, karar } = onay;
    try {
      if (islem === "sil") { await window.api["ucret:kararSil"](karar.id); toast.success("Taslak silindi"); }
      else {
        const r = islem === "uygula" ? await window.api["ucret:kararUygula"](karar.id, karar.surum) : await window.api["ucret:kararGeriAl"](karar.id);
        toast.success(`${r.kisi} kişinin ücreti ${islem === "uygula" ? "değişti" : "eski hâline döndü"}. ${r.yedek}.`);
      }
      setAcik(null);
      await yukle();
    } catch (e) { toast.error(hataMesaji(e), { duration: 15000 }); }
  };
  if (!liste) return <div className="p-4 text-sm text-muted-foreground">Yükleniyor…</div>;
  const k = onay?.karar;
  return (
    <>
      <OrnekTablo baslik="Ücret kararları" basliklar={[{ ad: "Karar" }, { ad: "Yürürlük" }, { ad: "Durum" }, { ad: "Kişi", sag: true }, { ad: "Net artış, aylık (₺)", sag: true }, { ad: "Brüt artış, aylık (₺)", sag: true }, { ad: "Hazırlayan" }, { ad: "" }]}>
        {!liste.length && <tr><td colSpan={8} className="px-3 py-6 text-center text-muted-foreground">Henüz karar yok. Zam ve sıkışma sekmesinde taslak kaydedin.</td></tr>}
        {liste.map((x) => (
          <tr key={x.id} className={cn("hover:bg-accent/40", acik?.id === x.id && "bg-accent/40")}>
            <td className="px-3 py-2"><button type="button" className="font-medium hover:underline" onClick={() => (acik?.id === x.id ? setAcik(null) : void getir(x.id, setAcik))}>{x.ad}</button></td>
            <td className="px-3 py-2 tabular">{tarih(x.yururluk)}</td>
            <td className="px-3 py-2"><DurumRozeti ton={DURUM[x.durum][1]}>{DURUM[x.durum][0]}</DurumRozeti></td>
            <td className="px-3 py-2 text-right tabular">{x.kisi}</td>
            <td className="px-3 py-2 text-right tabular">{kurusTl(x.farkNetKurus)}</td>
            <td className="px-3 py-2 text-right tabular">{kurusTl(x.farkBrutKurus)}</td>
            <td className="px-3 py-2 text-muted-foreground">{x.geriAlan ? `${x.geriAlan} geri aldı` : x.uygulayan ? `${x.uygulayan} uyguladı` : x.olusturan}</td>
            <td className="px-3 py-2"><div className="flex justify-end gap-1">
              {x.durum === "TASLAK" && !saltOkunur && <>
                <Button size="sm" variant="outline" className="h-6 text-xs" onClick={() => void getir(x.id, duzenle)}>Düzenle</Button>
                <Button size="sm" variant="ghost" className="h-6 text-xs" onClick={() => setOnay({ islem: "sil", karar: x })}>Sil</Button>
              </>}
              {x.durum === "TASLAK" && uygulayabilir && <Button size="sm" className="h-6 text-xs" onClick={() => setOnay({ islem: "uygula", karar: x })}>Onayla ve uygula</Button>}
              {x.durum === "UYGULANDI" && uygulayabilir && <Button size="sm" variant="outline" className="h-6 text-xs" onClick={() => setOnay({ islem: "geriAl", karar: x })}>Geri al</Button>}
            </div></td>
          </tr>
        ))}
      </OrnekTablo>
      {acik && (
        <OrnekTablo baslik={`${acik.ad}: ${acik.kisi} kişi`} basliklar={[{ ad: "Personel" }, { ad: "Firma" }, { ad: "Görev" }, { ad: "Biçim" }, { ad: "Eski (₺)", sag: true }, { ad: "Yeni (₺)", sag: true }, { ad: "Uyarı" }]}>
          {acik.satirlar.map((s) => (
            <tr key={s.personelId}>
              <td className="px-3 py-1.5 font-medium">{s.ad} {s.soyad}</td><td className="px-3 py-1.5 text-muted-foreground">{s.firmaKod}</td><td className="px-3 py-1.5">{s.gorev ?? "—"}</td>
              <td className="px-3 py-1.5">{s.tahakkukSekli === "NET" ? "Net" : "Brüt"}{s.ucretSekli === "GÜNLÜK" ? ", günlük" : ""}</td>
              <td className="px-3 py-1.5 text-right tabular">{kurusTl(s.eskiKurus)}</td><td className="px-3 py-1.5 text-right font-semibold tabular">{kurusTl(s.yeniKurus)}</td>
              <td className="px-3 py-1.5 text-xs text-muted-foreground">{s.uyarilar.map((u) => ZAM_UYARILARI[u]).join(", ")}</td>
            </tr>
          ))}
        </OrnekTablo>
      )}
      <Onay acik={!!onay} kapat={() => setOnay(null)} onayla={calistir}
        baslik={onay?.islem === "uygula" ? "Ücretler değişsin mi?" : onay?.islem === "geriAl" ? "Karar geri alınsın mı?" : "Taslak silinsin mi?"}
        onayMetni={onay?.islem === "uygula" ? "Onayla ve uygula" : onay?.islem === "geriAl" ? "Geri al" : "Sil"}
        aciklama={!k ? "" : onay?.islem === "uygula"
          ? `"${k.ad}" ile ${k.kisi} kişinin kartındaki ücret ${tarih(k.yururluk)} yürürlüğüyle değişecek. Önceki ayların bordrosu kilitli değilse işlem yapılmaz. Yürürlük ayı kilitlenene kadar geri alınabilir.`
          : onay?.islem === "geriAl" ? `"${k.ad}" kararındaki ${k.kisi} kişinin ücreti eski tutarına dönecek.` : `"${k.ad}" taslağı silinecek. Ücretler etkilenmez.`} />
    </>
  );
}

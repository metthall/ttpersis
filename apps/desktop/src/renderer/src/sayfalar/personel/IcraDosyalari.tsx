/**
 * Personel kartı "İcra / nafaka" sekmesi: icra (haciz) ve nafaka dosyaları.
 * Bordroda HACİZ / NAFAKA KESİNTİSİ bu dosyalardan otomatik hesaplanır (İİK 83): nafaka önce ve tam tutar,
 * haciz sıra numarasıyla, aylık en çok net ücretin 1/4'ü (tam TL), kalan borç bitince sıradakine geçer.
 */
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Pencil, Plus, Save, Trash2, X } from "lucide-react";
import { ICRA_DURUMLARI, type IcraDosyasi } from "../../../../shared/api";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hataMesaji } from "@/lib/bicim";
import { kurustanMetin, metindenKurus } from "@/lib/dogrulama";
import { useVeriTazele } from "@/lib/tazele";

interface Taslak {
  id: number | null;
  tur: "HACİZ" | "NAFAKA";
  sira: string;
  icra_dairesi: string;
  dosya_no: string;
  alacakli: string;
  toplam_borc: string;
  oran: string;
  aylik_tutar: string;
  baslangic: string;
  bitis: string;
  teblig_tarihi: string;
  cevap_son_tarihi: string;
  cevap_tarihi: string;
  durum: (typeof ICRA_DURUMLARI)[number];
  icra_iban: string;
  aciklama: string;
  aktif: boolean;
}

const buAy = () => new Date().toISOString().slice(0, 7);
const bos = (): Taslak => ({
  id: null, tur: "HACİZ", sira: "1", icra_dairesi: "", dosya_no: "", alacakli: "", toplam_borc: "", oran: "1/4",
  aylik_tutar: "", baslangic: buAy(), bitis: "", teblig_tarihi: "", cevap_son_tarihi: "", cevap_tarihi: "",
  durum: "AÇIK", icra_iban: "", aciklama: "", aktif: true,
});

const oranMetin = (o: string) => (o === "0.25" ? "1/4" : String(Number(o) * 100).replace(".", ",") + "%");
function oranCoz(m: string): string {
  const t = m.trim().replace(",", ".");
  if (/^1\/\d+$/.test(t)) return String(1 / Number(t.slice(2)));
  if (t.endsWith("%")) return String(Number(t.slice(0, -1)) / 100);
  return String(Number(t));
}
function cevapOner(teblig: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(teblig)) return "";
  const d = new Date(`${teblig}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  d.setUTCDate(d.getUTCDate() + 7);
  return d.toISOString().slice(0, 10);
}

export function IcraDosyalari({ personelId, saltOkunur, acik }: { personelId: number; saltOkunur: boolean; acik: boolean }) {
  const [liste, setListe] = useState<IcraDosyasi[]>([]);
  const [taslak, setTaslak] = useState<Taslak | null>(null);

  const yukle = useCallback(async () => {
    setListe(await window.api["kayit:liste"]("icra_dosyasi", { personel_id: personelId }, ["-tur", "sira", "id"]));
  }, [personelId]);
  useEffect(() => {
    if (acik) void yukle().catch((e) => toast.error(hataMesaji(e)));
  }, [acik, yukle]);
  useVeriTazele(() => (acik ? yukle() : undefined), { pencerede: true });

  const kaydet = async () => {
    if (!taslak) return;
    try {
      const kurus = (v: string) => (v.trim() ? metindenKurus(v) : null);
      const veri: Partial<IcraDosyasi> = {
        personel_id: personelId, tur: taslak.tur, sira: Number(taslak.sira || 1),
        icra_dairesi: taslak.icra_dairesi || null, dosya_no: taslak.dosya_no || null, alacakli: taslak.alacakli || null,
        toplam_borc_kurus: kurus(taslak.toplam_borc), oran: oranCoz(taslak.oran || "1/4"),
        aylik_tutar_kurus: kurus(taslak.aylik_tutar), baslangic: taslak.baslangic, bitis: taslak.bitis || null,
        teblig_tarihi: taslak.teblig_tarihi || null, cevap_son_tarihi: taslak.cevap_son_tarihi || null,
        cevap_tarihi: taslak.cevap_tarihi || null, durum: taslak.durum,
        icra_iban: taslak.icra_iban.trim() || null, aciklama: taslak.aciklama.trim() || null,
        aktif: taslak.aktif ? 1 : 0,
      };
      if (taslak.id) await window.api["kayit:guncelle"]("icra_dosyasi", taslak.id, veri);
      else await window.api["kayit:ekle"]("icra_dosyasi", veri);
      toast.success("Dosya kaydedildi");
      setTaslak(null);
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const sil = async (d: IcraDosyasi) => {
    if (!confirm(`${d.tur} dosyası ${d.dosya_no ?? ""} silinsin mi? Kilitli bordrolardaki kesintiler değişmez.`)) return;
    try {
      await window.api["kayit:sil"]("icra_dosyasi", d.id);
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const duzenle = (d: IcraDosyasi) => setTaslak({
    id: d.id, tur: d.tur, sira: String(d.sira), icra_dairesi: d.icra_dairesi ?? "", dosya_no: d.dosya_no ?? "",
    alacakli: d.alacakli ?? "", toplam_borc: d.toplam_borc_kurus == null ? "" : kurustanMetin(d.toplam_borc_kurus),
    oran: oranMetin(d.oran), aylik_tutar: d.aylik_tutar_kurus == null ? "" : kurustanMetin(d.aylik_tutar_kurus),
    baslangic: d.baslangic, bitis: d.bitis ?? "", teblig_tarihi: d.teblig_tarihi ?? "",
    cevap_son_tarihi: d.cevap_son_tarihi ?? "", cevap_tarihi: d.cevap_tarihi ?? "",
    durum: d.durum ?? "AÇIK", icra_iban: d.icra_iban ?? "", aciklama: d.aciklama ?? "",
    aktif: d.aktif === 1,
  });

  const alan = (ad: keyof Taslak, etiket: string, ek?: { tip?: string; yer?: string; sinif?: string; onChange?: (v: string) => void }) => (
    <div className={ek?.sinif ?? "space-y-1"}>
      <Label className="text-xs">{etiket}</Label>
      <Input className="h-8" type={ek?.tip ?? "text"} placeholder={ek?.yer} value={String(taslak![ad] ?? "")}
        onChange={(e) => (ek?.onChange ? ek.onChange(e.target.value) : setTaslak({ ...taslak!, [ad]: e.target.value }))} />
    </div>
  );

  return (
    <div className="space-y-3">
      <table className="w-full text-sm">
        <thead className="text-xs text-muted-foreground">
          <tr className="border-b text-left">
            <th className="py-1">Tür</th><th>Sıra</th><th>Daire / dosya</th><th>Alacaklı</th>
            <th className="text-right">Toplam borç</th><th className="text-right">Oran</th><th className="text-right">Aylık tutar</th>
            <th>Dönem</th><th>Tebliğ / Cevap</th><th>Durum</th><th />
          </tr>
        </thead>
        <tbody>
          {liste.map((d) => (
            <tr key={d.id} className="border-b last:border-0">
              <td className="py-1">{d.tur}</td>
              <td className="tabular">{d.sira}</td>
              <td>{[d.icra_dairesi, d.dosya_no].filter(Boolean).join(" · ") || "—"}</td>
              <td>{d.alacakli ?? "—"}</td>
              <td className="tabular text-right">{d.toplam_borc_kurus == null ? "—" : kurustanMetin(d.toplam_borc_kurus)}</td>
              <td className="tabular text-right">{d.tur === "HACİZ" ? oranMetin(d.oran) : "—"}</td>
              <td className="tabular text-right">{d.aylik_tutar_kurus == null ? "—" : kurustanMetin(d.aylik_tutar_kurus)}</td>
              <td className="tabular">{d.baslangic}{d.bitis ? ` – ${d.bitis}` : " →"}</td>
              <td className="text-xs tabular">{d.cevap_tarihi ? `Cevap: ${d.cevap_tarihi}` : d.cevap_son_tarihi ? `Son: ${d.cevap_son_tarihi}` : "—"}</td>
              <td>{d.durum ?? "AÇIK"} / {d.aktif ? "aktif" : "pasif"}</td>
              <td className="text-right">
                {!saltOkunur && (
                  <>
                    <Button type="button" size="icon" variant="ghost" className="size-7" title="Düzenle" onClick={() => duzenle(d)}><Pencil /></Button>
                    <Button type="button" size="icon" variant="ghost" className="size-7" title="Sil" onClick={() => void sil(d)}><Trash2 /></Button>
                  </>
                )}
              </td>
            </tr>
          ))}
          {!liste.length && (
            <tr><td colSpan={11} className="py-3 text-center text-muted-foreground">Dosya yok. Bordroda HACİZ / NAFAKA hücresine elle de yazılabilir.</td></tr>
          )}
        </tbody>
      </table>

      {taslak ? (
        <div className="grid grid-cols-4 gap-x-3 gap-y-2 rounded-md border p-3">
          <div className="space-y-1">
            <Label className="text-xs">Tür</Label>
            <Secim deger={taslak.tur} degisti={(v) => setTaslak({ ...taslak, tur: (v ?? "HACİZ") as Taslak["tur"] })}
              secenekler={[{ deger: "HACİZ", etiket: "Haciz (icra)" }, { deger: "NAFAKA", etiket: "Nafaka" }]} />
          </div>
          {alan("sira", "Sıra (öncelik)", { tip: "number" })}
          {alan("icra_dairesi", "İcra dairesi")}
          {alan("dosya_no", "Dosya no")}
          {alan("alacakli", "Alacaklı")}
          {alan("toplam_borc", "Toplam borç (TL)", { yer: "boş: sınırsız" })}
          {taslak.tur === "HACİZ" ? alan("oran", "Aylık oran", { yer: "1/4" }) : <div />}
          {alan("aylik_tutar", taslak.tur === "NAFAKA" ? "Aylık nafaka (TL)" : "Aylık sabit tutar (TL)", { yer: taslak.tur === "NAFAKA" ? "" : "boş: oran kadar" })}
          {alan("baslangic", "Başlangıç ayı", { tip: "month" })}
          {alan("bitis", "Bitiş ayı", { tip: "month" })}
          {alan("teblig_tarihi", "Tebliğ tarihi", {
            tip: "date",
            onChange: (v) => setTaslak((t) => t && ({ ...t, teblig_tarihi: v, cevap_son_tarihi: t.cevap_son_tarihi || cevapOner(v) })),
          })}
          {alan("cevap_son_tarihi", "Cevap son tarihi (+7 gün)", { tip: "date" })}
          {alan("cevap_tarihi", "Cevap tarihi", {
            tip: "date",
            onChange: (v) => setTaslak((t) => t && ({ ...t, cevap_tarihi: v, durum: v && t.durum === "AÇIK" ? "CEVAPLANDI" : t.durum })),
          })}
          <div className="space-y-1">
            <Label className="text-xs">Dosya durumu</Label>
            <Secim deger={taslak.durum} degisti={(v) => setTaslak({ ...taslak, durum: (v ?? "AÇIK") as Taslak["durum"] })}
              secenekler={[...ICRA_DURUMLARI]} />
          </div>
          {alan("icra_iban", "İcra dairesi IBAN", { yer: "TR..." })}
          {alan("aciklama", "Not / açıklama")}
          <label className="flex items-end gap-2 pb-1.5 text-sm">
            <input type="checkbox" checked={taslak.aktif} onChange={(e) => setTaslak({ ...taslak, aktif: e.target.checked })} /> Bordroda aktif
          </label>
          <div className="col-span-3 flex items-end justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setTaslak(null)}><X /> Vazgeç</Button>
            <Button type="button" size="sm" onClick={() => void kaydet()}><Save /> Kaydet</Button>
          </div>
        </div>
      ) : (
        !saltOkunur && <Button type="button" size="sm" variant="outline" onClick={() => setTaslak(bos())}><Plus /> Dosya ekle</Button>
      )}
      <p className="text-xs text-muted-foreground">
        Nafaka önce ve tam tutarla kesilir. Haciz dosyaları sıra numarasıyla işler: ilk dosya bitmeden sonraki kesilmez; aylık kesinti
        yasal kesintiler sonrası netin en çok oran kadarıdır (varsayılan 1/4, tam TL'ye aşağı) ve kalan borçla sınırlıdır. Kalan borç,
        kayıtlı bordrolardaki kesintilerden hesaplanır. Bordroda tutar elle değiştirilirse o ay otomatik hesap yapılmaz.
      </p>
    </div>
  );
}

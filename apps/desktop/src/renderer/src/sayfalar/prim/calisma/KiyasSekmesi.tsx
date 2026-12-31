/** İkramiye / Merkez – Depo: 2–6 çalışmayı / senaryoyu yan yana kıyaslama sekmesi. */
import { useEffect, useState } from "react";
import { CheckCircle2, FileSpreadsheet, FileText, GitCompare } from "lucide-react";
import { toast } from "sonner";
import type { PrimCalismaOzeti, PrimSenaryoKiyasSonucu } from "@bordro/db/prim-calisma";
import { Onay } from "@/components/Onay";
import { Button } from "@/components/ui/button";
import { hataMesaji } from "@/lib/bicim";
import { kurustanMetin } from "@/lib/dogrulama";
import { AY_ADI } from "@/lib/donem";
import { cn } from "@/lib/utils";
import { BilgiSeridi, DurumRozeti } from "../../yanhaklar/YanHaklarOrtak";
import { Bos, Kart } from "../ortak";

export function KiyasSekmesi({
  aktifId,
  liste,
  yaz,
  resmilesti,
}: {
  aktifId: number;
  liste: PrimCalismaOzeti[];
  yaz: boolean;
  resmilesti: () => unknown;
}) {
  const [secili, setSecili] = useState<number[]>(() => {
    const digerleri = liste.filter((x) => x.id !== aktifId).slice(0, 2).map((x) => x.id);
    return [aktifId, ...digerleri];
  });
  const [maliyetDahil, setMaliyetDahil] = useState(true);
  const [sonuc, setSonuc] = useState<PrimSenaryoKiyasSonucu | null>(null);
  const [sonucAnahtar, setSonucAnahtar] = useState("");
  const [onayId, setOnayId] = useState<number | null>(null);
  const [mesgul, setMesgul] = useState(false);

  const guncelAnahtar = `${secili.join(",")}|${maliyetDahil}`;
  const sonucGuncel = !!sonuc && sonucAnahtar === guncelAnahtar;

  useEffect(() => {
    setSecili((prev) => {
      const gecerli = prev.filter((id) => liste.some((x) => x.id === id));
      if (!gecerli.includes(aktifId)) return [aktifId, ...gecerli].slice(0, 6);
      return gecerli;
    });
  }, [aktifId, liste]);

  const degis = (id: number) => {
    setSecili((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 6) { toast.error("En fazla 6 çalışma karşılaştırılabilir"); return prev; }
      return [...prev, id];
    });
  };

  const kiyasla = async () => {
    if (secili.length < 2) { toast.error("En az 2 çalışma seçin"); return; }
    setMesgul(true);
    try {
      setSonuc(await window.api["prim:calismaKiyasla"](secili, maliyetDahil));
      setSonucAnahtar(guncelAnahtar);
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  const cikti = async (bicim: "xlsx" | "pdf") => {
    setMesgul(true);
    try {
      const s = await window.api["prim:calismaCikti"](secili[0] ?? aktifId, bicim, { maliyetDahil, kiyasIdler: secili });
      if (s) toast.success(`Karşılaştırmalı sunum (${bicim.toUpperCase()}) indirildi`);
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  const resmilestir = async (id: number) => {
    setMesgul(true);
    try {
      await window.api["prim:calismaResmilestir"](id);
      toast.success("Senaryo resmî çalışmaya çevrildi");
      await resmilesti();
      if (secili.length >= 2) await kiyasla();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  const enBuyukNet = Math.max(1, ...(sonuc?.satirlar.map((s) => s.toplamNetKurus) ?? [1]));
  const enBuyukMaliyet = Math.max(1, ...(sonuc?.satirlar.map((s) => s.toplamIsverenMaliyetFarkKurus ?? 0) ?? [1]));

  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-auto pb-4">
      <Kart baslik="Karşılaştırılacak çalışmalar (2–6 adet; ilk seçilen baz alınır)">
        <div className="space-y-3 p-4 text-xs">
          <div className="flex flex-wrap gap-2">
            {liste.map((x) => {
              const aktif = secili.includes(x.id);
              const sira = secili.indexOf(x.id);
              return (
                <button
                  key={x.id}
                  type="button"
                  aria-pressed={aktif}
                  onClick={() => degis(x.id)}
                  className={cn(
                    "flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-left transition-colors",
                    aktif ? "border-primary bg-primary/10 font-medium" : "hover:bg-accent/50",
                  )}
                >
                  {aktif && <span className="inline-flex size-4 items-center justify-center rounded-full bg-primary text-[10px] text-primary-foreground">{sira + 1}</span>}
                  <span>{x.ad}</span>
                  <span className="text-muted-foreground">({AY_ADI[x.ay - 1]?.slice(0, 3) ?? x.ay} {x.yil})</span>
                  {x.senaryo && <DurumRozeti ton="bilgi">Senaryo</DurumRozeti>}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            <label className="flex items-center gap-2">
              <input type="checkbox" className="size-4 accent-primary" checked={maliyetDahil} onChange={(e) => setMaliyetDahil(e.target.checked)} />
              <span>Gerçek bordro motoruyla işveren maliyetini dahil et</span>
            </label>
            <div className="flex items-center gap-2">
              <Button size="sm" disabled={mesgul || secili.length < 2} onClick={() => void kiyasla()}>
                <GitCompare className="size-3.5" /> Karşılaştır
              </Button>
              {sonucGuncel && (
                <>
                  <Button size="sm" variant="outline" disabled={mesgul} onClick={() => void cikti("xlsx")}>
                    <FileSpreadsheet className="size-3.5" /> Excel
                  </Button>
                  <Button size="sm" variant="outline" disabled={mesgul} onClick={() => void cikti("pdf")}>
                    <FileText className="size-3.5" /> PDF
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      </Kart>

      {!sonuc && (
        <Kart><Bos>Yukarıdan en az 2 çalışma/senaryo seçip "Karşılaştır" düğmesine tıklayın.</Bos></Kart>
      )}

      {sonuc && (
        <>
          {!sonucGuncel && <BilgiSeridi>Seçim veya maliyet seçeneği değişti; güncel karşılaştırma ve dışa aktarım için "Karşılaştır" düğmesine tıklayın.</BilgiSeridi>}
          {!!sonuc.uyarilar.length && <BilgiSeridi>{sonuc.uyarilar.join(" · ")}</BilgiSeridi>}

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {sonuc.satirlar.map((s) => (
              <div key={s.id} className={cn("flex flex-col justify-between gap-3 rounded-xl border bg-card p-4 text-xs", s.id === sonuc.bazId && "border-primary/60")}>
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold">{s.ad}</div>
                      <div className="text-muted-foreground">{AY_ADI[s.ay - 1]} {s.yil} · {s.kisiSayisi} kişi</div>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      {s.id === sonuc.bazId && <DurumRozeti ton="notr">Baz</DurumRozeti>}
                      {s.senaryo ? <DurumRozeti ton="bilgi">Senaryo</DurumRozeti> : <DurumRozeti ton={s.durum === "TASLAK" ? "uyari" : "yesil"}>{s.durum === "TASLAK" ? "Taslak" : "Gönderildi"}</DurumRozeti>}
                    </div>
                  </div>
                  <div className="rounded bg-muted/60 px-2.5 py-1.5 text-[11px] text-muted-foreground">{s.kuralMetni}</div>

                  <div className="space-y-2 pt-1">
                    <div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Toplam Net</span>
                        <b className="tabular">{kurustanMetin(s.toplamNetKurus)} ₺</b>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.round((s.toplamNetKurus / enBuyukNet) * 100)}%` }} />
                      </div>
                      {s.id !== sonuc.bazId && (
                        <div className={cn("mt-0.5 text-right text-[11px] tabular", s.netFarkKurus > 0 ? "text-amber-700 dark:text-amber-400" : s.netFarkKurus < 0 ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground")}>
                          {s.netFarkKurus > 0 ? "+" : s.netFarkKurus < 0 ? "−" : ""}{kurustanMetin(Math.abs(s.netFarkKurus))} ₺
                          {s.netFarkYuzde != null ? ` (${s.netFarkYuzde > 0 ? "+" : ""}%${s.netFarkYuzde})` : ""}
                        </div>
                      )}
                    </div>

                    {sonuc.maliyetDahil && s.toplamIsverenMaliyetFarkKurus !== null && (
                      <div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">İşveren Maliyeti</span>
                          <b className="tabular">{kurustanMetin(s.toplamIsverenMaliyetFarkKurus)} ₺</b>
                        </div>
                        <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
                          <div className="h-full rounded-full bg-primary" style={{ width: `${Math.round((s.toplamIsverenMaliyetFarkKurus / enBuyukMaliyet) * 100)}%` }} />
                        </div>
                        <div className="mt-0.5 flex justify-between text-[11px] text-muted-foreground tabular">
                          <span>Çarpan: {s.maliyetCarpani != null ? `${s.maliyetCarpani.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 3 })}x` : "—"}</span>
                          {s.id !== sonuc.bazId && s.maliyetFarkKurus !== null && (
                            <span className={s.maliyetFarkKurus > 0 ? "text-amber-700 dark:text-amber-400" : s.maliyetFarkKurus < 0 ? "text-emerald-700 dark:text-emerald-400" : ""}>
                              {s.maliyetFarkKurus > 0 ? "+" : s.maliyetFarkKurus < 0 ? "−" : ""}{kurustanMetin(Math.abs(s.maliyetFarkKurus))} ₺
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2 border-t pt-2 text-[11px]">
                      <div><span className="text-muted-foreground">Ortalama: </span><b className="tabular">{kurustanMetin(s.ortalamaNetKurus)} ₺</b></div>
                      <div><span className="text-muted-foreground">Ortanca: </span><b className="tabular">{kurustanMetin(s.ortancaNetKurus)} ₺</b></div>
                    </div>
                  </div>
                </div>

                {yaz && s.senaryo && (
                  <Button size="sm" variant="outline" className="h-7 w-full" disabled={mesgul} onClick={() => setOnayId(s.id)}>
                    <CheckCircle2 className="size-3.5" /> Resmî çalışmaya çevir
                  </Button>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      <Onay
        acik={onayId !== null}
        kapat={() => setOnayId(null)}
        onayla={async () => { if (onayId !== null) await resmilestir(onayId); }}
        onayMetni="Resmîleştir"
        baslik="Senaryo resmî çalışmaya çevrilsin mi?"
        aciklama="Bu işlemden sonra çalışma ana özete girer ve bordroya önerilebilir. İşlem denetim izine yazılır."
      />
    </div>
  );
}

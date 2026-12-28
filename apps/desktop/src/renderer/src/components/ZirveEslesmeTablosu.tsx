/**
 * Zirve Aktarımı ve Zirve Karşılaştırma ekranlarının paylaştığı sütun eşleştirme tablosu ve şablon yardımcıları.
 */
import { useMemo, useState } from "react";
import { RotateCcw, Save, Search, Trash2 } from "lucide-react";
import { sade, type ZirveAlanTanimi } from "@bordro/db/zirve-alanlar";
import type { ZirveAlanEslesme, ZirveEslesme, ZirveSablon } from "@bordro/db/tipler";
import type { ZirveExcelDosyaOzeti } from "../../../shared/api";
import { Secim, type Secenek } from "@/components/Secim";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const SABIT = "__sabit__";

export function sablonEslesmeUygula(
  s: ZirveSablon,
  basliklar: readonly string[],
): { eslesme: ZirveEslesme; eksik: string[] } {
  const eslesme: ZirveEslesme = {};
  const eksik: string[] = [];
  for (const [alan, v] of Object.entries(s.eslesme)) {
    if ("sabit" in v) {
      eslesme[alan] = v;
    } else {
      const i = basliklar.findIndex((b) => sade(b) === sade(v.baslik));
      if (i >= 0) eslesme[alan] = { sutun: i };
      else eksik.push(v.baslik);
    }
  }
  return { eslesme, eksik };
}

export function sablonEslesmeCikar(
  eslesme: ZirveEslesme,
  basliklar: readonly string[],
): ZirveSablon["eslesme"] {
  const kayit: ZirveSablon["eslesme"] = {};
  for (const [alan, v] of Object.entries(eslesme)) {
    if ("sabit" in v) kayit[alan] = v;
    else if (basliklar[v.sutun] !== undefined) kayit[alan] = { baslik: basliklar[v.sutun]! };
  }
  return kayit;
}

function eslesmeEsitMi(a: ZirveAlanEslesme | undefined, b: ZirveAlanEslesme | undefined): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  if ("sutun" in a && "sutun" in b) return a.sutun === b.sutun;
  if ("sabit" in a && "sabit" in b) return a.sabit === b.sabit;
  return false;
}

function ZorunluRozeti({ alan }: { alan: ZirveAlanTanimi }) {
  if (!alan.zorunlu) return null;
  return (
    <span
      className={cn(
        "rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
        alan.zorunlu === true
          ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
          : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
      )}
    >
      {alan.zorunlu === true ? "Zorunlu" : "Koşullu"}
    </span>
  );
}

interface SablonCubuguProps {
  sablonlar: ZirveSablon[];
  sablonAdi: string;
  setSablonAdi: (v: string) => void;
  sablonUygula: (ad: string) => void | Promise<void>;
  sablonKaydet: () => void | Promise<void>;
  sablonSil: () => void | Promise<void>;
  oneriyeSifirla: () => void;
  eslesmeVar: boolean;
  saltOkunur: boolean;
}

export function ZirveSablonCubugu({
  sablonlar, sablonAdi, setSablonAdi, sablonUygula, sablonKaydet, sablonSil, oneriyeSifirla, eslesmeVar, saltOkunur,
}: SablonCubuguProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-muted-foreground">Kayıtlı eşleştirme:</span>
      {sablonlar.length > 0 && (
        <Secim
          className="w-40"
          deger={sablonlar.some((s) => s.ad === sablonAdi) ? sablonAdi : null}
          yerTutucu="Şablon seçin"
          secenekler={sablonlar.map((s) => s.ad)}
          degisti={(v) => v && void sablonUygula(v)}
        />
      )}
      {!saltOkunur && (
        <>
          <Input
            className="h-8 w-40"
            placeholder="Şablon adı"
            value={sablonAdi}
            onChange={(e) => setSablonAdi(e.target.value)}
          />
          <Button
            size="sm"
            variant="outline"
            onClick={() => void sablonKaydet()}
            disabled={!sablonAdi.trim() || !eslesmeVar}
          >
            <Save className="size-3.5" /> Kaydet
          </Button>
          {sablonlar.some((s) => s.ad === sablonAdi) && (
            <Button size="sm" variant="ghost" title="Kayıtlı eşleştirmeyi sil" onClick={() => void sablonSil()}>
              <Trash2 className="size-3.5" />
            </Button>
          )}
        </>
      )}
      <Button size="sm" variant="ghost" onClick={oneriyeSifirla} title="Programın otomatik sütun önerisine dön">
        <RotateCcw className="size-3.5" /> Öneriye sıfırla
      </Button>
    </div>
  );
}

interface TabloProps {
  alanlar: readonly ZirveAlanTanimi[];
  dosya: ZirveExcelDosyaOzeti;
  eslesme: ZirveEslesme;
  oneri: ZirveEslesme;
  degisti: (alan: string, deger: ZirveAlanEslesme | null) => void;
  sabitListeler?: Record<string, Secenek[]>;
}

export function ZirveEslesmeTablosu({ alanlar, dosya, eslesme, oneri, degisti, sabitListeler }: TabloProps) {
  const [arama, setArama] = useState("");
  const [yalnizEslesen, setYalnizEslesen] = useState(false);

  const sutunSecenekleri = useMemo<Secenek[]>(
    () => dosya.basliklar.map((b, i) => ({ deger: String(i), etiket: b })),
    [dosya.basliklar],
  );

  const filtrelenmis = useMemo(() => {
    const q = sade(arama);
    return alanlar.filter((a) => {
      if (yalnizEslesen && !eslesme[a.alan]) return false;
      if (!q) return true;
      return sade(a.ad).includes(q) || sade(a.grup).includes(q) || sade(a.varsayilanBaslik ?? "").includes(q);
    });
  }, [alanlar, arama, yalnizEslesen, eslesme]);

  const gruplar = useMemo(() => [...new Set(filtrelenmis.map((a) => a.grup))], [filtrelenmis]);

  const sabitGirisi = (a: ZirveAlanTanimi, deger: string) => {
    const degis = (v: string) => degisti(a.alan, { sabit: v });
    const liste: Secenek[] | undefined =
      a.sabitSecenekler?.map((x) => ({ deger: x, etiket: x })) ?? sabitListeler?.[a.alan];
    if (liste?.length) {
      return <Secim deger={deger || null} degisti={(v) => degis(v ?? "")} secenekler={liste} yerTutucu="Değer seçin" />;
    }
    return (
      <Input
        className="h-8"
        value={deger}
        placeholder={a.aciklama || "Sabit değer girin"}
        onChange={(e) => degis(e.target.value)}
      />
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="relative w-64">
          <Search className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-muted-foreground" />
          <Input
            className="h-7 pl-8 text-xs"
            placeholder="Alan ara (TC, ücret, lokasyon...)"
            value={arama}
            onChange={(e) => setArama(e.target.value)}
          />
        </div>
        <label className="flex items-center gap-2 text-muted-foreground">
          <Checkbox checked={yalnizEslesen} onCheckedChange={(c) => setYalnizEslesen(c === true)} />
          Yalnız eşleştirilen alanlar ({Object.keys(eslesme).length}/{alanlar.length})
        </label>
      </div>

      <div className="min-h-0 flex-1 overflow-auto rounded-lg border">
        <table className="w-full table-fixed text-sm">
          <thead className="sticky top-0 z-10 bg-card text-left text-muted-foreground">
            <tr className="border-b">
              <th className="w-[31%] px-4 py-2 font-medium">Program alanı</th>
              <th className="w-[35%] px-2 py-2 font-medium">Excel sütunu</th>
              <th className="px-4 py-2 font-medium">Örnek değerler ve durum</th>
            </tr>
          </thead>
          {gruplar.map((g) => (
            <tbody key={g}>
              <tr className="border-t bg-muted/40">
                <td colSpan={3} className="px-4 py-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {g}
                </td>
              </tr>
              {filtrelenmis.filter((a) => a.grup === g).map((a) => {
                const e = eslesme[a.alan];
                const o = oneri[a.alan];
                const secenekler = a.sabitOlur
                  ? [...sutunSecenekleri, { deger: SABIT, etiket: "✎ Sabit değer (tüm satırlar)" }]
                  : sutunSecenekleri;
                const zorunluEksik = !e && a.zorunlu === true;
                const oneridenFarkli = !eslesmeEsitMi(e, o);
                const sabitBos = e && "sabit" in e && !e.sabit.trim();

                return (
                  <tr
                    key={a.alan}
                    className={cn(
                      "border-t align-top",
                      (zorunluEksik || sabitBos) && "bg-red-50 dark:bg-red-950/30",
                    )}
                  >
                    <td className="px-4 py-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium">{a.ad}</span>
                        <ZorunluRozeti alan={a} />
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {a.varsayilanBaslik ? `Zirve: ${a.varsayilanBaslik}` : "Opsiyonel alan"}
                        {a.aciklama ? ` · ${a.aciklama}` : ""}
                      </div>
                    </td>
                    <td className="space-y-1.5 px-2 py-2">
                      <Secim
                        deger={!e ? null : "sabit" in e ? SABIT : String(e.sutun)}
                        bos="— eşleştirilmedi —"
                        secenekler={secenekler}
                        degisti={(v) => degisti(a.alan, v === null ? null : v === SABIT ? { sabit: "" } : { sutun: Number(v) })}
                      />
                      {e && "sabit" in e && sabitGirisi(a, e.sabit)}
                    </td>
                    <td className="px-4 py-2 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          {e && "sutun" in e && (
                            <div className="truncate text-muted-foreground" title={dosya.ornekler[e.sutun]?.join(" | ")}>
                              {dosya.ornekler[e.sutun]?.join(" | ") || "(sütun boş)"}
                            </div>
                          )}
                          {e && "sabit" in e && (
                            <div className="text-muted-foreground">
                              Sabit: <b>{e.sabit || "(boş)"}</b>
                            </div>
                          )}
                          {!e && (
                            <div className="text-muted-foreground/70">
                              {zorunluEksik ? "Zorunlu alan — sütun veya değer seçin" : "Eşleştirilmedi"}
                            </div>
                          )}
                        </div>
                        {e && !oneridenFarkli && o && (
                          <Badge variant="outline" className="shrink-0 text-[10px] font-normal">Öneri</Badge>
                        )}
                        {oneridenFarkli && (
                          <Badge
                            variant="outline"
                            className="shrink-0 border-amber-300 bg-amber-50 text-[10px] font-normal text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-300"
                          >
                            Değiştirildi
                          </Badge>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  );
}

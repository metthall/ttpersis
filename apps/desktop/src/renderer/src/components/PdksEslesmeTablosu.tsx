/**
 * PDKS İçe Aktar (Aylık Puantaj / Passgage Dökümü) için sütun eşleştirme tablosu ve şablon yardımcıları.
 */
import { useMemo } from "react";
import { RotateCcw, Save, Trash2 } from "lucide-react";
import { pdksCakisanSutunlar, sade, type PdksAlanTanimi } from "@bordro/db/pdks-alanlar";
import type { PdksAlanEslesme, PdksEslesme, PdksExcelDosyaOzeti, PdksGunGrubu, PdksSablon } from "@bordro/db/tipler";
import { Secim, type Secenek } from "@/components/Secim";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const SABIT = "__sabit__";

export function pdksSablonUygula(
  s: PdksSablon,
  basliklar: readonly string[],
  gunGruplari: readonly PdksGunGrubu[],
): { eslesme: PdksEslesme; eksik: string[] } {
  const eslesme: PdksEslesme = {};
  const eksik: string[] = [];
  for (const [alan, v] of Object.entries(s.eslesme)) {
    if ("sabit" in v) {
      eslesme[alan] = v;
    } else if ("onEk" in v) {
      const g = gunGruplari.find((x) => sade(x.onEk) === sade(v.onEk));
      if (g) eslesme[alan] = { onEk: g.onEk };
      else eksik.push(`${v.onEk}1..31`);
    } else {
      const i = basliklar.findIndex((b) => sade(b) === sade(v.baslik));
      if (i >= 0) eslesme[alan] = { sutun: i };
      else eksik.push(v.baslik);
    }
  }
  return { eslesme, eksik };
}

export function pdksSablonCikar(
  eslesme: PdksEslesme,
  basliklar: readonly string[],
): PdksSablon["eslesme"] {
  const kayit: PdksSablon["eslesme"] = {};
  for (const [alan, v] of Object.entries(eslesme)) {
    if ("sabit" in v) kayit[alan] = v;
    else if ("onEk" in v) kayit[alan] = v;
    else if (basliklar[v.sutun] !== undefined) kayit[alan] = { baslik: basliklar[v.sutun]! };
  }
  return kayit;
}

function eslesmeEsitMi(a: PdksAlanEslesme | undefined, b: PdksAlanEslesme | undefined): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  if ("sutun" in a && "sutun" in b) return a.sutun === b.sutun;
  if ("onEk" in a && "onEk" in b) return sade(a.onEk) === sade(b.onEk);
  if ("sabit" in a && "sabit" in b) return a.sabit === b.sabit;
  return false;
}

function ZorunluRozeti({ durum }: { durum?: boolean | "kosullu" }) {
  if (!durum) return null;
  return (
    <span
      className={cn(
        "rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
        durum === true
          ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
          : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
      )}
    >
      {durum === true ? "Zorunlu" : "Koşullu"}
    </span>
  );
}

interface SablonCubuguProps {
  sablonlar: PdksSablon[];
  sablonAdi: string;
  setSablonAdi: (v: string) => void;
  sablonUygula: (ad: string) => void | Promise<void>;
  sablonKaydet: () => void | Promise<void>;
  sablonSil: () => void | Promise<void>;
  oneriyeSifirla: () => void;
  eslesmeVar: boolean;
  saltOkunur: boolean;
}

export function PdksSablonCubugu({
  sablonlar, sablonAdi, setSablonAdi, sablonUygula, sablonKaydet, sablonSil, oneriyeSifirla, eslesmeVar, saltOkunur,
}: SablonCubuguProps) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted-foreground">Kayıtlı eşleştirme:</span>
      {sablonlar.length > 0 && (
        <Secim
          className="w-44"
          deger={sablonlar.some((s) => s.ad === sablonAdi) ? sablonAdi : null}
          yerTutucu="Şablon seçin"
          secenekler={sablonlar.map((s) => s.ad)}
          degisti={(v) => v && void sablonUygula(v)}
        />
      )}
      {!saltOkunur && (
        <>
          <Input
            className="h-8 w-44"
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
  alanlar: readonly PdksAlanTanimi[];
  dosya: PdksExcelDosyaOzeti;
  eslesme: PdksEslesme;
  oneri: PdksEslesme;
  degisti: (alan: string, deger: PdksAlanEslesme | null) => void;
  sabitListeler?: Record<string, Secenek[]>;
  isimleEsle?: boolean;
  lokasyonKaynakAdi?: string | null;
}

export function PdksEslesmeTablosu({
  alanlar, dosya, eslesme, oneri, degisti, sabitListeler, isimleEsle = false, lokasyonKaynakAdi = null,
}: TabloProps) {
  const sutunSecenekleri = useMemo<Secenek[]>(
    () => dosya.basliklar.map((b, i) => ({ deger: String(i), etiket: b })),
    [dosya.basliklar],
  );

  const grupSecenekleri = useMemo<Secenek[]>(
    () =>
      dosya.gunGruplari.map((g) => ({
        deger: g.onEk,
        etiket: `${g.onEk} (${g.gunler[0]}–${g.gunler.at(-1)} · ${g.gunler.length} gün)`,
      })),
    [dosya.gunGruplari],
  );

  const grupHarita = useMemo(
    () => new Map(dosya.gunGruplari.map((g) => [sade(g.onEk), g])),
    [dosya.gunGruplari],
  );

  const cakisanlar = useMemo(() => pdksCakisanSutunlar(eslesme), [eslesme]);
  const gruplar = useMemo(() => [...new Set(alanlar.map((a) => a.grup))], [alanlar]);
  const aylikMi = useMemo(() => alanlar.some((x) => x.alan === "gun_lokasyon"), [alanlar]);

  const sabitGirisi = (a: PdksAlanTanimi, deger: string) => {
    const degis = (v: string) => degisti(a.alan, { sabit: v });
    const liste = sabitListeler?.[a.alan];
    if (liste?.length && a.alan !== "gun_tarih") {
      return <Secim deger={deger || null} degisti={(v) => degis(v ?? "")} secenekler={liste} yerTutucu="Değer seçin" />;
    }
    return (
      <Input
        className="h-8"
        value={deger}
        placeholder={a.sabitYerTutucu || a.aciklama || "Sabit değer girin"}
        onChange={(e) => degis(e.target.value)}
      />
    );
  };

  return (
    <div className="min-h-0 flex-1 overflow-auto rounded-lg border">
      <table className="w-full table-fixed text-sm">
        <thead className="sticky top-0 z-10 bg-card text-left text-muted-foreground">
          <tr className="border-b">
            <th className="w-[31%] px-4 py-2 font-medium">Program alanı</th>
            <th className="w-[35%] px-2 py-2 font-medium">Excel sütunu / gün bloğu</th>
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
            {alanlar.filter((a) => a.grup === g).map((a) => {
              const e = eslesme[a.alan];
              const o = oneri[a.alan];
              const gunGrubu = a.tur === "gunGrubu";
              const bazSecenekler = gunGrubu ? grupSecenekleri : sutunSecenekleri;
              const secenekler = a.sabitOlur
                ? [...bazSecenekler, { deger: SABIT, etiket: "✎ Sabit değer (tüm satırlar)" }]
                : bazSecenekler;
              const kodAlani = a.alan === "lokasyon_kod" || a.alan === "gun_lokasyon_kod";
              const otoKod = isimleEsle && kodAlani;
              const etkinAd = isimleEsle && a.alan === "lokasyon" ? a.ad.replace(/\s*\(opsiyonel\)$/i, "") : a.ad;
              const etkinZorunlu: boolean | "kosullu" | undefined = otoKod
                ? undefined
                : isimleEsle && a.alan === "lokasyon"
                  ? (aylikMi ? "kosullu" : true)
                  : isimleEsle && a.alan === "gun_lokasyon"
                    ? "kosullu"
                    : a.zorunlu;
              const etkinAciklama = otoKod
                ? "İsimle eşleştirme açık — ortak kod otomatik bulunacak (isteğe bağlı)"
                : isimleEsle && a.alan === "lokasyon"
                  ? (aylikMi
                    ? "Günlük Mağaza / Lokasyon Adı yoksa zorunlu — isimden ortak kod bulunur"
                    : "Zorunlu — isimden ortak kod bulunur")
                  : isimleEsle && a.alan === "gun_lokasyon"
                    ? "Varsayılan Lokasyon Adı yoksa zorunlu — günlük mağaza isminden ortak kod bulunur"
                    : a.aciklama;
              const zorunluEksik = etkinZorunlu === true
                ? !e
                : (isimleEsle && aylikMi && (a.alan === "lokasyon" || a.alan === "gun_lokasyon")
                  ? (!eslesme.lokasyon && !eslesme.gun_lokasyon)
                  : false);
              const sabitBos = e && "sabit" in e && !e.sabit.trim();
              const donemHatali =
                a.alan === "gun_tarih" && e && "sabit" in e && e.sabit.trim() !== "" && !/^\d{4}-(0[1-9]|1[0-2])$/.test(e.sabit.trim());
              const cakisma = cakisanlar.has(a.alan);
              const oneridenFarkli = !eslesmeEsitMi(e, o);
              const seciliGrup = e && "onEk" in e ? grupHarita.get(sade(e.onEk)) : undefined;

              return (
                <tr
                  key={a.alan}
                  className={cn(
                    "border-t align-top",
                    (zorunluEksik || sabitBos || donemHatali) && "bg-red-50 dark:bg-red-950/30",
                    !(zorunluEksik || sabitBos || donemHatali) && cakisma && "bg-amber-50 dark:bg-amber-950/25",
                    otoKod && !e && "opacity-75",
                  )}
                >
                  <td className="px-4 py-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium">{etkinAd}</span>
                      <ZorunluRozeti durum={etkinZorunlu} />
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {otoKod
                        ? etkinAciklama
                        : (
                          <>
                            {a.varsayilanBaslik ? `Varsayılan: ${a.varsayilanBaslik}` : "Opsiyonel alan"}
                            {etkinAciklama ? ` · ${etkinAciklama}` : ""}
                          </>
                        )}
                    </div>
                  </td>
                  <td className="space-y-1.5 px-2 py-2">
                    <Secim
                      deger={
                        !e ? null
                          : "sabit" in e ? SABIT
                            : "onEk" in e ? e.onEk
                              : String(e.sutun)
                      }
                      bos="— eşleştirilmedi —"
                      secenekler={secenekler}
                      degisti={(v) => {
                        if (v === null) degisti(a.alan, null);
                        else if (v === SABIT) degisti(a.alan, { sabit: "" });
                        else if (gunGrubu) degisti(a.alan, { onEk: v });
                        else degisti(a.alan, { sutun: Number(v) });
                      }}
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
                        {e && "onEk" in e && (
                          <div className="truncate text-muted-foreground" title={seciliGrup?.ornekler.join(" | ")}>
                            {seciliGrup
                              ? `${seciliGrup.gunler.length} gün (${seciliGrup.ornekBaslik}) · ${seciliGrup.ornekler.join(" | ") || "(boş)"}`
                              : "(gün bloğu bulunamadı)"}
                          </div>
                        )}
                        {e && "sabit" in e && (
                          <div className={cn("text-muted-foreground", donemHatali && "text-destructive")}>
                            Sabit: <b>{e.sabit || "(boş)"}</b>
                            {donemHatali ? " (YYYY-AA olmalı)" : ""}
                          </div>
                        )}
                        {!e && otoKod && (
                          <div className="text-emerald-700 dark:text-emerald-400">
                            Otomatik — &quot;{lokasyonKaynakAdi ?? "seçili sütun"}&quot; tablosundan kod bulunacak
                          </div>
                        )}
                        {!e && !otoKod && (
                          <div className="text-muted-foreground/70">
                            {zorunluEksik ? "Zorunlu alan — sütun veya değer seçin" : "Eşleştirilmedi"}
                          </div>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {!e && otoKod && (
                          <Badge
                            variant="outline"
                            className="border-emerald-300 bg-emerald-50 text-[10px] font-normal text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                          >
                            Otomatik
                          </Badge>
                        )}
                        {cakisma && (
                          <Badge
                            variant="outline"
                            className="border-red-300 bg-red-50 text-[10px] font-normal text-red-800 dark:border-red-700 dark:bg-red-950 dark:text-red-300"
                          >
                            Çakışıyor
                          </Badge>
                        )}
                        {e && !oneridenFarkli && o && (
                          <Badge variant="outline" className="text-[10px] font-normal">Öneri</Badge>
                        )}
                        {oneridenFarkli && (
                          <Badge
                            variant="outline"
                            className="border-amber-300 bg-amber-50 text-[10px] font-normal text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-300"
                          >
                            Değiştirildi
                          </Badge>
                        )}
                      </div>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}
